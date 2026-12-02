import {createClient} from "https://esm.sh/@supabase/supabase-js@2.49.4";
import {collectRecovery} from "./recoveryCore.js";
import {collectActivitySummaries} from "./activityAudit.js";
import {fetchFitAudit} from "./fitAudit.js";
import {decodeFitArchive} from "./fitDecoder.ts";
import {fetchGarminZones} from "./heartRateZones.js";
const headers={"Content-Type":"application/json","Cache-Control":"no-store"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return reply({error:"method_not_allowed"},405);
 let body;try{const raw=await req.text();if(raw.length>1024)return reply({error:"invalid_request"},400);body=JSON.parse(raw);}catch{return reply({error:"invalid_request"},400);}
 if(!body||typeof body.job_id!=="string"||!(/^[0-9a-f-]{36}$/i.test(body.job_id))||typeof body.ticket!=="string"||!(/^[a-f0-9]{64}$/.test(body.ticket)))return reply({error:"unauthorized"},401);
 const c=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await c.rpc("claim_garmin_sync_job",{p_job_id:body.job_id,p_ticket:body.ticket});
 const job=data?.[0];if(error||!job)return reply({error:"unauthorized"},401);
 let result;
 try{
  result=await collectRecovery(Deno.env.get("GARMIN_PERSONAL_API_KEY"),job.start_date,job.end_date,async(source,payload,daily)=>{
   const fetched_at=new Date().toISOString();
   const batch=await c.from("garmin_recovery_batches").upsert({user_id:job.user_id,source,start_date:job.start_date,end_date:job.end_date,payload,fetched_at},{onConflict:"user_id,source,start_date,end_date"});
   if(batch.error)throw Error("batch_write_failed");
   if(daily.length){
    const d=await c.from("garmin_recovery_daily").upsert(daily.map(row=>({...row,source,user_id:job.user_id,fetched_at})),{onConflict:"user_id,source,calendar_date"});
    if(d.error)throw Error("daily_write_failed");
   }
  },fetch,async(token:string)=>{
   const audit=await collectActivitySummaries(token,job.start_date,job.end_date,async(rows)=>{
   const fetched_at=new Date().toISOString();
   const result=await c.from("garmin_activity_summary").upsert(rows.map(row=>({...row,user_id:job.user_id,fetched_at})),{onConflict:"user_id,activity_id"});
   if(result.error)throw Error("activity_summary_write_failed");
   });
   if(!["complete","partial"].includes(audit.status))return audit;
   let zone_status="not_due";
   try{
    const previous=await c.from("garmin_hr_zone_snapshot").select("fetched_at,status").eq("user_id",job.user_id).maybeSingle();
    if(previous.error)throw Error("zone_query_failed");
    if(!previous.data||Date.now()-Date.parse(previous.data.fetched_at)>86400000){
     const result=await fetchGarminZones(token);zone_status=result.status;
     if(result.status==="complete"||previous.data?.status!=="complete"){
      const saved=await c.from("garmin_hr_zone_snapshot").upsert({user_id:job.user_id,status:result.status,zones:result.zones,fetched_at:new Date().toISOString()},{onConflict:"user_id"});
      if(saved.error)throw Error("zone_save_failed");
     }
     if([401,429].includes(result.httpStatus??0))return {...audit,zone_status,fit_status:"rate_or_auth_limit",fit_processed:0,stream_processed:0};
    }
   }catch{zone_status="failed";}
   let fit_status="complete",fit_processed=0,stream_processed=0;
   try{
    const [activities,processed,streams,priorities]=await Promise.all([
     c.from("garmin_activity_summary").select("activity_id,start_local").eq("user_id",job.user_id).order("start_local",{ascending:false}).limit(1000),
     c.from("garmin_fit_audit").select("activity_id,status,fetched_at").eq("user_id",job.user_id).order("fetched_at",{ascending:false}).limit(1000),
     c.from("garmin_fit_streams").select("activity_id,status,fetched_at").eq("user_id",job.user_id).order("fetched_at",{ascending:false}).limit(1000),
     c.from("garmin_fit_priority").select("activity_id,requested_at").eq("user_id",job.user_id).order("requested_at",{ascending:true}).limit(1000)
    ]);
    if(activities.error||processed.error||streams.error)throw Error("fit_query_failed");
    const seen=new Set((streams.data||[]).filter(r=>["complete","no_records","invalid_fit","too_large"].includes(r.status)||Date.now()-Date.parse(r.fetched_at)<86400000).map(r=>r.activity_id));
    const prior=new Map((processed.data||[]).map(r=>[r.activity_id,r.status]));
    const priorityIds=new Map((priorities.data||[]).map((r,i)=>[r.activity_id,i]));
    const pending=(activities.data||[]).filter(r=>!seen.has(r.activity_id));
    // Reserve at most one slot for explicitly requested historical review. Preserve newest-first imports.
    const priority=pending.filter(r=>priorityIds.has(r.activity_id)).sort((a,b)=>(priorityIds.get(a.activity_id)??Infinity)-(priorityIds.get(b.activity_id)??Infinity))[0];
    const selected=[...pending.slice(0,1),...(priority&&priority.activity_id!==pending[0]?.activity_id?[priority]:pending.slice(1,2))];
    for(const a of selected){
     const result=await fetchFitAudit(token,a.activity_id,decodeFitArchive);
     const fetched_at=new Date().toISOString();
     if(["complete","no_laps"].includes(result.status)||!["complete","no_laps"].includes(prior.get(a.activity_id)||"")){
      const saved=await c.from("garmin_fit_audit").upsert({user_id:job.user_id,activity_id:a.activity_id,status:result.status,laps:result.laps,fetched_at},{onConflict:"user_id,activity_id"});
      if(saved.error)throw Error("fit_save_failed");
     }
     const stream=result.stream??{status:result.status==="complete"||result.status==="no_laps"?"invalid_fit":result.status,points:[],timer_events:[],coverage:{}};
     const streamSaved=await c.from("garmin_fit_streams").upsert({user_id:job.user_id,activity_id:a.activity_id,...stream,fetched_at},{onConflict:"user_id,activity_id"});
     if(streamSaved.error)throw Error("fit_stream_save_failed");
     stream_processed++;
     fit_processed++;
     if([401,429].includes(result.httpStatus??0)){fit_status="rate_or_auth_limit";break;}
    }
   }catch{fit_status="failed";}
   return {...audit,fit_status,fit_processed,stream_processed,zone_status};
  });
 }catch{result={status:"failed",sources:[]};}
 const status=["complete","partial"].includes(result.status)?result.status:"failed";
 const done=await c.from("garmin_sync_jobs").update({status,finished_at:new Date().toISOString(),result}).eq("id",body.job_id).eq("status","running");
 if(done.error)return reply({error:"status_write_failed"},500);
 return reply({status});
});

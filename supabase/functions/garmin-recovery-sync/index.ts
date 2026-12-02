import {createClient} from "https://esm.sh/@supabase/supabase-js@2.49.4";
import {collectRecovery} from "./recoveryCore.js";
import {collectActivitySummaries} from "./activityAudit.js";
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
  },fetch,async(token:string)=>collectActivitySummaries(token,job.start_date,job.end_date,async(rows)=>{
   const fetched_at=new Date().toISOString();
   const result=await c.from("garmin_activity_summary").upsert(rows.map(row=>({...row,user_id:job.user_id,fetched_at})),{onConflict:"user_id,activity_id"});
   if(result.error)throw Error("activity_summary_write_failed");
  }));
 }catch{result={status:"failed",sources:[]};}
 const status=["complete","partial"].includes(result.status)?result.status:"failed";
 const done=await c.from("garmin_sync_jobs").update({status,finished_at:new Date().toISOString(),result}).eq("id",body.job_id).eq("status","running");
 if(done.error)return reply({error:"status_write_failed"},500);
 return reply({status});
});

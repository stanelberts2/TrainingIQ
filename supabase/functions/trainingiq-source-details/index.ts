import {createClient} from "https://esm.sh/@supabase/supabase-js@2.49.4";
import {getValidStravaToken} from "../_shared/strava_client.js";
import {normalizeStreams,normalizeIntervals} from "./normalize.js";
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
async function fetchBounded(url:string,authorization:string){
 const r=await fetch(url,{headers:{Authorization:authorization,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(12000)});
 if(r.status===404||r.status===403)return null;
 if(!r.ok)throw Error("provider_http_"+r.status);
 const reader=r.body?.getReader();if(!reader)throw Error("missing_body");const chunks:Uint8Array[]=[];let total=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>8_000_000){await reader.cancel();throw Error("too_large");}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(total);let offset=0;for(const x of chunks){bytes.set(x,offset);offset+=x.length;}
 return JSON.parse(new TextDecoder().decode(bytes));
}
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return reply({error:"method_not_allowed"},405);
 let body;try{const raw=await req.text();if(raw.length>1024)return reply({error:"invalid_request"},400);body=JSON.parse(raw);}catch{return reply({error:"invalid_request"},400);}
 if(!body||typeof body.job_id!=="string"||!(/^[0-9a-f-]{36}$/i.test(body.job_id))||typeof body.ticket!=="string"||!(/^[a-f0-9]{64}$/.test(body.ticket)))return reply({error:"unauthorized"},401);
 const c=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
 const claim=await c.rpc("claim_trainingiq_source_details",{p_job_id:body.job_id,p_ticket:body.ticket});
 const owner=claim.data?.[0]?.user_id;if(claim.error||!owner)return reply({error:"unauthorized"},401);
 const result:Record<string,unknown>={};let successful=0,attempted=0;
 for(const provider of ["strava","intervals_icu"]){
  const fetched_at=new Date().toISOString();let activity_id="",status="failed",intervals:any[]=[],points:any[]=[],coverage={},stream_status="not_fetched";
  try{
   const pending=await c.from("trainingiq_source_detail_candidates").select("activity_id").eq("user_id",owner).eq("provider",provider).or("detail_status.is.null,and(detail_status.in.(failed,partial,unavailable),fetched_at.lt."+new Date(Date.now()-86400000).toISOString()+")").order("activity_date",{ascending:false}).order("has_garmin_fit",{ascending:false}).order("activity_id").limit(1).maybeSingle();
   if(pending.error)throw Error("queue_query_failed");
   if(!pending.data){result[provider]={status:"not_due"};continue;}
   activity_id=pending.data.activity_id;attempted++;
   let auth="",base="";
   if(provider==="strava"){
    if(!/^\d{1,24}$/.test(activity_id))throw Error("invalid_id");
    const d=await c.from("data_sources").select("*").eq("user_id",owner).eq("provider","strava").single();
    if(d.error||!d.data)throw Error("not_connected");
    auth="Bearer "+await getValidStravaToken(c,d.data);base="https://www.strava.com/api/v3/activities/"+activity_id;
   }else{
    if(!/^i\d{1,24}$/.test(activity_id))throw Error("invalid_id");
    const key=Deno.env.get("INTERVALS_ICU_API_KEY");if(!key)throw Error("not_connected");
    auth="Basic "+btoa("API_KEY:"+key);base="https://intervals.icu/api/v1/activity/"+activity_id;
    const detail=await fetchBounded(base+"?intervals=true",auth);
    if(detail&&String(detail.id)!==activity_id)throw Error("detail_id_mismatch");
    if(detail)intervals=normalizeIntervals(detail);
   }
   const params="time,distance,heartrate,velocity_smooth,watts,cadence,altitude,temp";
   const raw=await fetchBounded(base+(provider==="strava"?"/streams?keys="+params+"&key_by_type=true":"/streams.json?types="+params),auth);
   if(raw){const s=normalizeStreams(raw);points=s.points;coverage=s.coverage;stream_status=s.status;}
   status=stream_status==="complete"?"complete":intervals.length?"partial":"unavailable";
   if(status==="complete"||status==="partial")successful++;
  }catch{status="failed";}
  if(activity_id){
   const saved=await c.from("trainingiq_source_details").upsert({user_id:owner,provider,activity_id,detail_status:status,intervals,points,coverage,fetched_at},{onConflict:"user_id,provider,activity_id"});
   if(saved.error)status="failed";
  }
  result[provider]={status,interval_count:intervals.length,points:points.length,stream_status,coverage};
 }
 const status=attempted===0||successful===attempted?"complete":successful?"partial":"failed";
 const done=await c.from("trainingiq_provider_refresh_jobs").update({status,finished_at:new Date().toISOString(),result}).eq("id",body.job_id).eq("status","running");
 return done.error?reply({error:"status_write_failed"},500):reply({status});
});

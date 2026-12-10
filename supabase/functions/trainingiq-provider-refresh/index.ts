import {createClient} from "https://esm.sh/@supabase/supabase-js@2.49.4";
import {getValidStravaToken} from "../_shared/strava_client.js";
import {mapStravaActivityToWorkoutRows} from "../_shared/strava_mapper.js";
import {normalizeStrava,normalizeIntervals,deduplicate,recentRange} from "./sourceSummary.js";
import {refreshExistingIntervalsFitness} from "./wellness.js";
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
async function fetchJson(url:string,authorization:string,expectArray=true,allowMissing=false){
 const r=await fetch(url,{headers:{Authorization:authorization,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(15000)});
 if(r.status===404&&allowMissing)return expectArray?[]:{};
 if(!r.ok)throw Error("provider_http_"+r.status);
 const length=Number(r.headers.get("content-length"));if(length>2_000_000)throw Error("too_large");
 const reader=r.body?.getReader();if(!reader)throw Error("missing_body");let total=0;const chunks=[];try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>2_000_000){await reader.cancel();throw Error("too_large");}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(total);let offset=0;for(const x of chunks){bytes.set(x,offset);offset+=x.length;}
 const body=JSON.parse(new TextDecoder().decode(bytes));if(expectArray?(!Array.isArray(body)||body.length>2000):(!body||typeof body!=="object"||Array.isArray(body)))throw Error("unexpected_response");return body;
}
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return reply({error:"method_not_allowed"},405);
 let body;try{const raw=await req.text();if(raw.length>1024)return reply({error:"invalid_request"},400);body=JSON.parse(raw);}catch{return reply({error:"invalid_request"},400);}
 if(!body||typeof body.job_id!=="string"||!(/^[0-9a-f-]{36}$/i.test(body.job_id))||typeof body.ticket!=="string"||!(/^[a-f0-9]{64}$/.test(body.ticket)))return reply({error:"unauthorized"},401);
 const c=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
 const claim=await c.rpc("claim_trainingiq_provider_refresh",{p_job_id:body.job_id,p_ticket:body.ticket});
 const owner=claim.data?.[0]?.user_id;if(claim.error||!owner)return reply({error:"unauthorized"},401);
 const purpose=await c.from("trainingiq_provider_refresh_jobs").select("kind").eq("id",body.job_id).eq("user_id",owner).single();
 if(purpose.error)return reply({error:"job_lookup_failed"},500);
 if(["webhook_check","webhook_repair"].includes(purpose.data.kind)){
  let status="failed",subscription_count:null|number=null,subscription_id:null|string=null;
  try{
   const clientId=Deno.env.get("STRAVA_CLIENT_ID"),clientSecret=Deno.env.get("STRAVA_CLIENT_SECRET");
   if(!clientId||!clientSecret)status="not_configured";
   else{
    // Strava's documented subscription GET uses application credentials in its query.
    // Never log the URL, provider response or application credentials.
    const url="https://www.strava.com/api/v3/push_subscriptions?"+new URLSearchParams({client_id:clientId,client_secret:clientSecret});
    const response=await fetch(url,{headers:{Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw Error("subscription_request_failed");
    let rows=await response.json();if(!Array.isArray(rows)||rows.length>10)throw Error("unexpected_subscription_response");
    const expected=Deno.env.get("SUPABASE_URL")!.replace(/\/$/,"")+"/functions/v1/strava-webhook";
    if(rows.length===0&&purpose.data.kind==="webhook_repair"){
     const verify=Deno.env.get("STRAVA_VERIFY_TOKEN");if(!verify)throw Error("missing_verification_config");
     const creation=await fetch("https://www.strava.com/api/v3/push_subscriptions",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,callback_url:expected,verify_token:verify}),redirect:"error",signal:AbortSignal.timeout(15000)});
     if(!creation.ok)throw Error("subscription_creation_failed");
     const confirmed=await fetch(url,{headers:{Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(10000)});
     if(!confirmed.ok)throw Error("subscription_confirmation_failed");
     rows=await confirmed.json();if(!Array.isArray(rows)||rows.length>10)throw Error("unexpected_subscription_response");
    }
    subscription_count=rows.length;
    const match=rows.find(r=>r.callback_url===expected&&/^\d{1,24}$/.test(String(r.id)));
    subscription_id=match?String(match.id):null;
    status=rows.length===0?"missing":match?"configured":"other_callback";
   }
  }catch{status="failed";}
  const saved=await c.from("trainingiq_strava_webhook_audit").upsert({user_id:owner,status,subscription_count,subscription_id,checked_at:new Date().toISOString()},{onConflict:"user_id"});
  const done=await c.from("trainingiq_provider_refresh_jobs").update({status:saved.error||status==="failed"?"failed":"complete",finished_at:new Date().toISOString(),result:{webhook_status:status,subscription_count}}).eq("id",body.job_id).eq("status","running");
  return done.error||saved.error?reply({error:"status_write_failed"},500):reply({status});
 }
 const result:Record<string,unknown>={};let successful=0;
 for(const provider of ["strava","intervals_icu"]){
  const checked_at=new Date().toISOString();let status="failed",records=0,appended=0;
  try{
   let raw:any[]=[],normalized:any[]=[];
   if(provider==="strava"){
    const d=await c.from("data_sources").select("*").eq("user_id",owner).eq("provider","strava").maybeSingle();
    if(d.error)throw Error("source_lookup_failed");
    if(!d.data){status="not_connected";}else{
     const token=await getValidStravaToken(c,d.data);const {start}=recentRange();
     raw=await fetchJson("https://www.strava.com/api/v3/athlete/activities?per_page=100&page=1&after="+Math.floor(Date.parse(start+"T00:00:00Z")/1000),"Bearer "+token);
     normalized=raw.map(normalizeStrava);status=normalized.some(x=>!x)||raw.length===100?"partial":"complete";
     // Import missing source IDs only. Existing workouts, manual reviews and laps remain intact.
     const ids=deduplicate(normalized).map(r=>r.activity_id);
     if(ids.length){
      const existing=await c.from("workouts").select("external_id").eq("user_id",owner).eq("source","strava").in("external_id",ids);
      if(existing.error)throw Error("existing_lookup_failed");
      const seen=new Set((existing.data||[]).map(r=>r.external_id)),missing=ids.filter(id=>!seen.has(id));
      if(missing.length>2)status="partial";
      for(const id of missing.slice(0,2)){
       try{
        const base="https://www.strava.com/api/v3/activities/"+id,auth="Bearer "+token;
        const activity=await fetchJson(base+"?include_all_efforts=true",auth,false);
        if(String(activity.id)!==id)throw Error("activity_id_mismatch");
        const laps=await fetchJson(base+"/laps",auth,true,true);
        const streams=await fetchJson(base+"/streams?keys=time,distance,heartrate,velocity_smooth,altitude,grade_smooth,temp&key_by_type=true",auth,false,true);
        const mapped=mapStravaActivityToWorkoutRows(activity,laps,owner,streams);
        // Keep the existing mapped training metrics, omit location fields from newly imported raw records.
        const rawActivity={...mapped.workout.raw_payload.strava_activity};
        for(const k of ["map","start_latlng","end_latlng","location_city","location_state","location_country","athlete","photos","segment_efforts","best_efforts"])delete rawActivity[k];
        mapped.workout.raw_payload.strava_activity=rawActivity;
        const saved=await c.rpc("insert_new_strava_workout",{p_user_id:owner,p_workout:mapped.workout,p_laps:mapped.laps});
        if(saved.error)throw Error("new_workout_write_failed");
        if(saved.data===true)appended++;
       }catch{status="partial";}
      }
     }
    }
   }else{
    const key=Deno.env.get("INTERVALS_ICU_API_KEY");const athlete=String(Deno.env.get("INTERVALS_ICU_ATHLETE_ID")||"0").trim();
    if(!key){status="not_connected";}else{
     const id=/^\d+$/.test(athlete)&&athlete!=="0"?"i"+athlete:athlete;
     if(!/^(?:0|i\d+)$/.test(id))throw Error("invalid_athlete_config");
     const {start,end}=recentRange();
     const authorization="Basic "+btoa("API_KEY:"+key);
     raw=await fetchJson("https://intervals.icu/api/v1/athlete/"+id+"/activities?"+new URLSearchParams({oldest:start,newest:end}),authorization);
     normalized=raw.map(normalizeIntervals);status=normalized.some(x=>!x)?"partial":"complete";
     try {
      result.intervals_fitness=await refreshExistingIntervalsFitness({client:c,owner,athleteId:id,authorization,fetchJson});
     } catch {
      result.intervals_fitness={status:"failed",records:0};
     }
    }
   }
   const rows=deduplicate(normalized);
   if(rows.length){const saved=await c.from("trainingiq_provider_activity_snapshot").upsert(rows.map(r=>({...r,user_id:owner,provider,fetched_at:checked_at})),{onConflict:"user_id,provider,activity_id"});if(saved.error)throw Error("snapshot_write_failed");}
   records=rows.length;if(["complete","partial"].includes(status))successful++;
  }catch{status="failed";}
  const prior=await c.from("trainingiq_provider_refresh_status").select("last_success_at").eq("user_id",owner).eq("provider",provider).maybeSingle();
  const saved=await c.from("trainingiq_provider_refresh_status").upsert({user_id:owner,provider,status,checked_at,last_success_at:status==="complete"?checked_at:prior.data?.last_success_at??null,records},{onConflict:"user_id,provider"});
  result[provider]={status:saved.error?"status_write_failed":status,records,appended};
 }
 const status=successful===2&&["strava","intervals_icu"].every((p)=>(result[p] as {status:string})?.status==="complete")?"complete":successful?"partial":"failed";
 const done=await c.from("trainingiq_provider_refresh_jobs").update({status,finished_at:new Date().toISOString(),result}).eq("id",body.job_id).eq("status","running");
 return done.error?reply({error:"status_write_failed"},500):reply({status});
});

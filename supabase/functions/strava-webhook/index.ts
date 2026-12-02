import {createClient} from "https://esm.sh/@supabase/supabase-js@2.49.4";
import {getValidStravaToken} from "../_shared/strava_client.js";
import {mapStravaWebhookEvent,mapStravaActivityToWorkoutRows} from "../_shared/strava_mapper.js";
import {normalizeStrava} from "../trainingiq-provider-refresh/sourceSummary.js";
import {validateWebhookEvent} from "./validateEvent.js";
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
async function fetchBounded(url:string,token:string,array=false,allowMissing=false){
 const r=await fetch(url,{headers:{Authorization:"Bearer "+token,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(15000)});
 if(r.status===404&&allowMissing)return array?[]:{};
 if(!r.ok)throw Error("provider_request_failed");
 const reader=r.body?.getReader();if(!reader)throw Error("missing_body");let total=0;const chunks=[];try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>2_000_000){await reader.cancel();throw Error("too_large");}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(total);let offset=0;for(const x of chunks){bytes.set(x,offset);offset+=x.length;}
 const b=JSON.parse(new TextDecoder().decode(bytes));if(array?(!Array.isArray(b)||b.length>1000):(!b||typeof b!=="object"||Array.isArray(b)))throw Error("unexpected_response");return b;
}
Deno.serve(async(req:Request)=>{
 const url=new URL(req.url);
 if(req.method==="GET"){
  const verify=Deno.env.get("STRAVA_VERIFY_TOKEN"),token=url.searchParams.get("hub.verify_token"),challenge=url.searchParams.get("hub.challenge");
  if(!verify||token!==verify||!challenge||challenge.length>256)return reply({error:"forbidden"},403);
  return reply({"hub.challenge":challenge});
 }
 if(req.method!=="POST")return reply({error:"method_not_allowed"},405);
 let payload;try{const raw=await req.text();if(raw.length>4096)return reply({error:"invalid_event"},400);payload=validateWebhookEvent(JSON.parse(raw));}catch{return reply({error:"invalid_event"},400);}
 if(!payload)return reply({error:"invalid_event"},400);
 const c=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
 const source=await c.from("data_sources").select("user_id").eq("provider","strava").eq("external_account_id",payload.owner_id).maybeSingle();
 if(source.error)return reply({error:"lookup_failed"},503);
 const owner=source.data?.user_id;
 if(!owner)return reply({received:true});
 const subscription=await c.from("trainingiq_strava_webhook_audit").select("subscription_id,status").eq("user_id",owner).eq("status","configured").maybeSingle();
 if(subscription.error)return reply({error:"lookup_failed"},503);
 if(subscription.data?.subscription_id!==payload.subscription_id)return reply({received:true});
 const event=await c.from("strava_webhook_events").insert(mapStravaWebhookEvent(payload,owner)).select("id").single();
 if(event.error?.code==="23505")return reply({received:true,duplicate:true});
 if(event.error||!event.data)return reply({error:"event_write_failed"},503);
 const run=async()=>{
  let error="";
  try{
   if(payload.aspect_type==="delete"){error="source_deleted_review_required";}
   else{
    const d=await c.from("data_sources").select("*").eq("provider","strava").eq("user_id",owner).eq("external_account_id",payload.owner_id).single();
    if(d.error||!d.data)throw Error("source_missing");
    const token=await getValidStravaToken(c,d.data),id=payload.object_id,base="https://www.strava.com/api/v3/activities/"+id;
    const activity=await fetchBounded(base+"?include_all_efforts=true",token);
    if(String(activity.id)!==id)throw Error("id_mismatch");
    const normalized=normalizeStrava(activity);if(!normalized)throw Error("invalid_activity");
    const saved=await c.from("trainingiq_provider_activity_snapshot").upsert({...normalized,user_id:owner,provider:"strava",fetched_at:new Date().toISOString()},{onConflict:"user_id,provider,activity_id"});
    if(saved.error)throw Error("snapshot_write_failed");
    const existing=await c.from("workouts").select("id").eq("user_id",owner).eq("source","strava").eq("external_id",id).limit(1);
    if(existing.error)throw Error("workout_lookup_failed");
    if(!existing.data?.length){
     const laps=await fetchBounded(base+"/laps",token,true,true);
     const streams=await fetchBounded(base+"/streams?keys=time,distance,heartrate,velocity_smooth,altitude,grade_smooth,temp&key_by_type=true",token,false,true);
     const mapped=mapStravaActivityToWorkoutRows(activity,laps,owner,streams);
     const rawActivity={...mapped.workout.raw_payload.strava_activity};
     for(const k of ["map","start_latlng","end_latlng","location_city","location_state","location_country","athlete","photos","segment_efforts","best_efforts"])delete rawActivity[k];
     mapped.workout.raw_payload.strava_activity=rawActivity;
     const r=await c.rpc("insert_new_strava_workout",{p_user_id:owner,p_workout:mapped.workout,p_laps:mapped.laps});
     if(r.error)throw Error("append_failed");
    }
   }
  }catch{error="provider_import_failed";}
  await c.from("strava_webhook_events").update({processed_at:new Date().toISOString(),processing_error:error}).eq("id",event.data.id).eq("user_id",owner);
 };
 const runtime=(globalThis as any).EdgeRuntime;
 if(runtime?.waitUntil)runtime.waitUntil(run());else await run();
 return reply({received:true});
});

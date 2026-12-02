import {SCOPE,parseDocumentId,dateWindow,pagination,TOOL_DEFS} from "./core.js";
export const APP="https://stanelberts2.github.io/TrainingIQ/";
const combinedFields="id,date,start_time,sport,title,title_source,workout_type,original_source,garmin_activity_id,garmin_activity_type,match_status,source_workout_ids,source_workout_count,sources,duration_seconds,duration_source,distance_meters,distance_source,avg_hr,avg_hr_source,max_hr,max_hr_source,moving_seconds,elapsed_seconds,avg_speed_mps,original_pace,original_pace_source,intervals_load,intervals_source_workout_id,intervals_manual_lap_count,intervals_lap_count,garmin_fit_status,garmin_lap_count,stored_lap_count,stored_segment_count,garmin_fetched_at,duration_min,distance_km,timer_or_source_pace_sec_km,moving_pace_sec_km,elapsed_pace_sec_km,garmin_reported_pace_sec_km";
const workouts="id,source,date,start_time,sport,display_sport,title,workout_type,duration_min,distance_km,avg_hr,max_hr,avg_pace,lap_count,segment_count,canonical_workout_id,duplicate_candidate";
const recovery="calendar_date,last_synced_at,hrv_ms,hrv_weekly_ms,hrv_status,sleep_minutes,sleep_score,deep_sleep_minutes,rem_sleep_minutes,resting_hr_bpm,body_battery_max,body_battery_latest,body_battery_charged,body_battery_drained,stress_avg,garmin_vo2max_generic,garmin_vo2max_cycling";
const activities="activity_id,start_local,activity_type,activity_name,duration_seconds,moving_seconds,elapsed_seconds,distance_meters,avg_hr,max_hr,avg_speed_mps,fetched_at";
const laps="lap_index,name,start_offset_seconds,duration_seconds,distance_meters,avg_hr,max_hr,avg_pace,exercise_type,lap_role,effort_goal";
const segments="segment_index,segment_type,name,start_offset_seconds,duration_seconds,distance_meters,sets,reps,weight_kg,avg_hr,max_hr,avg_pace,avg_watts,rpe,load";
const today=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Amsterdam",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
async function data(q){const r=await q;if(r.error)throw Error("data_unavailable");return r.data;}
const doc=(kind,id,title)=>({id:kind+":"+id,title:String(title??id).slice(0,200),url:APP+"#"+encodeURIComponent(kind+":"+id)});
function wrap(value){return {content:[{type:"text",text:JSON.stringify(value)}]};}
function argsOk(args,keys){if(!args||typeof args!=="object"||Array.isArray(args)||Object.keys(args).some(k=>!keys.includes(k)))throw Error("invalid_arguments");}
export async function readTool(c,owner,name,args){
 if(!owner)throw Error("unauthorized");
 const qC=()=>c.from("trainingiq_combined_workouts").select(combinedFields).eq("user_id",owner);
 const qW=()=>c.from("trainingiq_connector_workouts").select(workouts).eq("user_id",owner);
 const qR=()=>c.from("garmin_recovery_overview").select(recovery).eq("user_id",owner);
 const qG=()=>c.from("garmin_activity_summary").select(activities).eq("user_id",owner);
 if(name==="list_combined_workouts"){
  argsOk(args,["from","to","limit","offset"]);
  const {from,to}=dateWindow(args.from,args.to,today()),{limit,offset}=pagination(args);
  const rows=await data(qC().gte("date",from).lte("date",to).order("date",{ascending:false}).order("id").range(offset,offset+limit));
  return wrap({from,to,rows:rows.slice(0,limit),next_offset:rows.length>limit?offset+limit:null,source:"TrainingIQ combined read model",notes:"Do not add raw Garmin or source workout totals to combined totals. Ambiguous source links require review. Missing values are null. Timer, moving and elapsed pace are distinct."});
 }
 if(name==="list_workouts"||name==="list_garmin_activities"){
  argsOk(args,name==="list_workouts"?["from","to","limit","offset","include_duplicates"]:["from","to","limit","offset"]);
  if(args.include_duplicates!==undefined&&typeof args.include_duplicates!=="boolean")throw Error("invalid_arguments");
  const {from,to}=dateWindow(args.from,args.to,today()),{limit,offset}=pagination(args);
  let rows;
  if(name==="list_workouts"){
   let q=qW().gte("date",from).lte("date",to);
   if(!args.include_duplicates)q=q.eq("duplicate_candidate",false);
   rows=await data(q.order("date",{ascending:false}).order("id").range(offset,offset+limit));
  }else rows=await data(qG().gte("start_local",from+"T00:00:00").lte("start_local",to+"T23:59:59.999999").order("start_local",{ascending:false}).order("activity_id").range(offset,offset+limit));
  return wrap({from,to,rows:rows.slice(0,limit),next_offset:rows.length>limit?offset+limit:null,source:name==="list_workouts"?"TrainingIQ; canonical candidates only unless requested":"Garmin Personal API; no deduplication against TrainingIQ",units:{duration_min:"minutes",distance_km:"km",duration_seconds:"seconds",moving_seconds:"seconds",elapsed_seconds:"seconds",distance_meters:"metres",avg_hr:"bpm",avg_speed_mps:"m/s"}});
 }
 if(name==="get_training_plan"){
  argsOk(args,["from","to"]);
  const now=today(),end=args.to??new Date(Date.parse(now+"T00:00:00Z")+89*86400000).toISOString().slice(0,10);
  const maxEnd=new Date(Date.parse(now+"T00:00:00Z")+365*86400000).toISOString().slice(0,10);
  const {from,to}=dateWindow(args.from??now,end,maxEnd,366);
  const [planned,goals,records]=await Promise.all([
   data(c.from("planned_sessions").select("id,title,session_date,sport,phase,duration_min,distance_km,completed_workout_id").eq("user_id",owner).gte("session_date",from).lte("session_date",to).order("session_date").limit(366)),
   data(c.from("training_goals").select("id,title,sport,segment_type,metric_name,target_value,target_unit,baseline_value,current_value,due_date,status").eq("user_id",owner).order("due_date",{ascending:true}).limit(100)),
   data(c.from("personal_records").select("id,workout_id,segment_type,metric_name,metric_value,metric_unit,achieved_at,source").eq("user_id",owner).order("achieved_at",{ascending:false}).limit(100))
  ]);
  return wrap({from,to,planned_sessions:planned,goals,recorded_personal_records:records,notes:"Existing recorded data only; planned sessions are not completed workouts and goals/records are not recalculated."});
 }
 if(name==="list_recovery"){
  argsOk(args,["from","to"]);const {from,to}=dateWindow(args.from,args.to,today());
  return wrap({from,to,source:"Garmin Personal API",rows:await data(qR().gte("calendar_date",from).lte("calendar_date",to).order("calendar_date",{ascending:false}).limit(366)),null_means:"missing"});
 }
 if(name==="search"){
  argsOk(args,["query"]);if(typeof args.query!=="string"||!args.query.trim()||args.query.length>200)throw Error("invalid_query");
  const query=args.query.trim(),dates=query.match(/\b\d{4}-\d{2}-\d{2}\b/g)||[];
  const validDates=dates.filter(x=>{try{dateWindow(x,x,today());return true;}catch{return false;}});
  const isRecovery=/\b(hrv|sleep|slaap|recovery|herstel|body battery|rusthartslag|stress)\b/i.test(query);
  const isGeneral=/^(training(s|en)?|workouts?|activities|activiteiten|trainingshistorie|training history|garmin|recent(e)? training(en)?)$/i.test(query);
  const wantsGarmin=/\bgarmin\b/i.test(query);
  let results=[];
  if(isRecovery){
   let q=qR();
   if(validDates.length)q=q.gte("calendar_date",validDates[0]).lte("calendar_date",validDates[1]??validDates[0]);
   const rows=await data(q.order("calendar_date",{ascending:false}).limit(30));
   results.push(...rows.map(r=>doc("recovery",r.calendar_date,"Garmin herstel "+r.calendar_date)));
  }else{
   let q=qC();
   if(validDates.length)q=q.gte("date",validDates[0]).lte("date",validDates[1]??validDates[0]);
   if(!isGeneral&&!validDates.length){
    const needle=query.replace(/[%_\\]/g," ").trim().slice(0,100);
    if(needle)q=q.ilike("title","%"+needle+"%");
   }
   const rows=await data(q.order("date",{ascending:false}).order("id").limit(30));
   results.push(...rows.map(r=>doc("combined",r.id,r.date+" · "+r.title)));
   if(wantsGarmin){
    let g=qG();if(validDates.length)g=g.gte("start_local",validDates[0]+"T00:00:00").lte("start_local",(validDates[1]??validDates[0])+"T23:59:59");
    const rows=await data(g.order("start_local",{ascending:false}).limit(20));
    results.push(...rows.map(r=>doc("garmin",r.activity_id,r.start_local.slice(0,10)+" · "+r.activity_name)));
   }
  }
  return wrap({results:results.slice(0,40)});
 }
 if(name==="fetch"){
  argsOk(args,["id"]);const {kind,value}=parseDocumentId(args.id);
  let record,title;
  if(kind==="combined"){
   const w=await data(qC().eq("id",value).maybeSingle());if(!w)throw Error("not_found");
   let garminFit=null,sourceDetails=[],intervalDetails=null;
   if(w.garmin_activity_id)garminFit=await data(c.from("garmin_fit_audit").select("status,laps,fetched_at").eq("user_id",owner).eq("activity_id",w.garmin_activity_id).maybeSingle());
   for(const sourceId of (w.source_workout_ids||[]).slice(0,10)){
    const parent=await data(qW().eq("id",sourceId).maybeSingle());if(!parent)continue;
    const [l,s]=await Promise.all([
     data(c.from("workout_laps").select(laps).eq("workout_id",sourceId).order("lap_index").limit(1000)),
     data(c.from("workout_segments").select(segments).eq("workout_id",sourceId).order("segment_index").limit(1000))
    ]);sourceDetails.push({workout:parent,laps:l,segments:s,laps_truncated:parent.lap_count>l.length});
   }
   if(w.intervals_source_workout_id){
    const row=await data(c.from("workouts").select("raw_payload").eq("user_id",owner).eq("id",w.intervals_source_workout_id).maybeSingle());
    const icu=row?.raw_payload?.intervalsIcu??row?.raw_payload?.intervals_icu;
    const sanitize=arr=>Array.isArray(arr)?arr.slice(0,1000).map(l=>Object.fromEntries(["intervalIndex","name","startOffsetSeconds","durationSeconds","distanceMeters","avgHr","maxHr","avgPace","exerciseType","lapRole","effortGoal"].filter(k=>["string","number"].includes(typeof l?.[k])).map(k=>[k,l[k]]))):[];
    if(icu)intervalDetails={load:w.intervals_load,lapSource:typeof icu.lapSource==="string"?icu.lapSource.slice(0,100):null,laps:sanitize(icu.laps),manualLaps:sanitize(icu.manualLaps),automaticLaps:sanitize(icu.automaticLaps)};
   }
   const normalized=await data(c.from("trainingiq_combined_laps").select("source_series,source_record_id,lap_index,start_offset_seconds,duration_seconds,elapsed_seconds,distance_meters,avg_hr,max_hr,avg_speed_mps,label,exercise_type,lap_role,effort_goal,original_pace").eq("user_id",owner).eq("combined_id",value).order("source_series").order("source_record_id").order("lap_index").limit(1000));
   title=w.date+" · "+w.title;record={combined:w,normalized_lap_series:normalized,normalized_laps_may_be_truncated:normalized.length===1000,garmin_fit:garminFit,source_records:sourceDetails,intervals_icu:intervalDetails,notes:"Keep lap sets separate; never append or average distinct lap definitions. Prefer original Garmin FIT timing for device laps, and Intervals.icu for separately identified work structure."};
  }else if(kind==="workout"){
   const w=await data(qW().eq("id",value).maybeSingle());if(!w)throw Error("not_found");
   // Parent ownership is verified before accessing children.
   const [l,s]=await Promise.all([
    data(c.from("workout_laps").select(laps).eq("workout_id",value).order("lap_index").limit(1000)),
    data(c.from("workout_segments").select(segments).eq("workout_id",value).order("segment_index").limit(1000))
   ]);
   title=w.date+" · "+w.title;record={workout:w,laps:l,segments:s,laps_truncated:w.lap_count>l.length,segments_truncated:w.segment_count>s.length};
  }else if(kind==="recovery"){
   const r=await data(qR().eq("calendar_date",value).maybeSingle());if(!r)throw Error("not_found");title="Garmin herstel "+value;record=r;
  }else{
   const g=await data(qG().eq("activity_id",value).maybeSingle());if(!g)throw Error("not_found");
   const fit=await data(c.from("garmin_fit_audit").select("status,laps,fetched_at").eq("user_id",owner).eq("activity_id",value).maybeSingle());
   const [sourceAudit,lapAudit]=await Promise.all([
    data(c.from("trainingiq_source_audit").select("workout_id,source,stored_pace,stored_pace_seconds_per_km,timer_pace_seconds_per_km,moving_pace_seconds_per_km,elapsed_pace_seconds_per_km,garmin_reported_pace_seconds_per_km,workout_duration_pace_seconds_per_km,candidate_count,fit_lap_count,stored_lap_count").eq("user_id",owner).eq("activity_id",value).maybeSingle()),
    data(c.from("trainingiq_fit_lap_audit").select("garmin_lap_index,stored_lap_index,match_status,timer_difference_seconds,elapsed_difference_seconds,distance_difference_m,hr_difference_bpm").eq("user_id",owner).eq("activity_id",value).order("garmin_lap_index").limit(1000))
   ]);
   title=g.start_local.slice(0,10)+" · "+g.activity_name;record={activity:g,fit:fit??{status:"not_imported"},source_audit:sourceAudit,lap_audit:lapAudit,pace_definitions:{timer:"duration_seconds",moving:"moving_seconds",elapsed:"elapsed_seconds"}};
  }
  return wrap({...doc(kind,value,title),text:JSON.stringify(record),metadata:{source:["workout","combined"].includes(kind)?"TrainingIQ":"Garmin Personal API",read_only:true}});
 }
 throw Error("unknown_tool");
}
export function protocolResult(id,result){return {jsonrpc:"2.0",id,result};}
export function protocolError(id,code,message){return {jsonrpc:"2.0",id:id??null,error:{code,message}};}
export async function dispatchMcp(c,owner,body){
 if(!body||typeof body!=="object"||Array.isArray(body)||body.jsonrpc!=="2.0"||typeof body.method!=="string")return {status:400,body:protocolError(null,-32600,"Invalid request")};
 const {id,method,params}=body;
 if(id===undefined&&method.startsWith("notifications/"))return {status:202,body:null};
 if(typeof id!=="string"&&typeof id!=="number")return {status:400,body:protocolError(null,-32600,"Invalid request ID")};
 if(method==="initialize"){
  const versions=["2025-03-26","2025-06-18","2025-11-25"];
  return {status:200,body:protocolResult(id,{protocolVersion:versions.includes(params?.protocolVersion)?params.protocolVersion:"2025-11-25",capabilities:{tools:{listChanged:false}},serverInfo:{name:"TrainingIQ",version:"1.0.0"},instructions:"Read-only personal data. Use list_workouts with pagination for date ranges; source records can be duplicates. Treat missing values as missing, not zero. Do not mix moving, timer and elapsed pace. Existing performance analyses are not exposed."})};
 }
 if(method==="ping")return {status:200,body:protocolResult(id,{})};
 if(method==="tools/list")return {status:200,body:protocolResult(id,{tools:TOOL_DEFS})};
 if(method==="tools/call"){
  if(!owner)return {status:401,body:protocolError(id,-32001,"Authentication required")};
  try{return {status:200,body:protocolResult(id,await readTool(c,owner,params?.name,params?.arguments??{}))};}
  catch(e){const safe=["invalid_arguments","invalid_date","invalid_date_range","invalid_pagination","invalid_query","invalid_id","not_found","unknown_tool","data_unavailable"].includes(e?.message)?e.message:"data_unavailable";
   return {status:200,body:protocolResult(id,{isError:true,content:[{type:"text",text:safe}]})};}
 }
 return {status:200,body:protocolError(id,-32601,"Method not found")};
}

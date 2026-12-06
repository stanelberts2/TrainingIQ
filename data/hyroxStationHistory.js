import {summarizeMeasuredErg} from "./ergMeasuredSummary.js";
export const STATION_TYPES=["ski_erg","sled_push","sled_pull","burpee_broad_jump","row_erg","farmer_carry","sandbag_lunge","wall_ball"];
const weighted=new Set(["sled_push","sled_pull","farmer_carry","sandbag_lunge","wall_ball"]);
const erg=new Set(["ski_erg","row_erg"]);
const positive=v=>(typeof v==="number"||typeof v==="string"&&v.trim())&&Number.isFinite(Number(v))&&Number(v)>0?Number(v):null;
const nonWork=new Set(["rest","recovery","transition","warmup","warm_up","cooldown","cool_down"]);
function context(w){
 const title=String(w.title||"").toLowerCase().replace(/[_-]/g," ");
 const category=String(w.rawPayload?.reviewContext?.bulkCategory||w.workoutType||"").toLowerCase();
 if(/\b(sim|simulation|simulatie)\b/.test(title))return "simulation";
 if(/race/.test(category)||/\b(race|wedstrijd|competition)\b/.test(title)&&!/race pace/.test(title)){
  // Race divisions must be explicitly complete; never compare solo with doubles or unknown divisions.
  const division=title.match(/\b(men(?:'s)?|women(?:'s)?|mixed)\s+(open|pro)\s+(solo|doubles|duo)\b/);
  return division?"race:"+division[1].replace("'s","")+":"+division[2]+":"+division[3].replace("duo","doubles"):"race_unknown";
 }
 return /compromis/.test(title+" "+category)?"compromised":"training";
}
function block(w,item,type,representation,index){
 const seconds=positive(item.durationSeconds),raw=item.rawPayload||{};
 if(!seconds||raw.metricUnavailable||nonWork.has(item.lapRole))return null;
 const distance=erg.has(type)?summarizeMeasuredErg(representation==="segments"?{segments:[item]}:{laps:[item]})[0]?.distanceMeters??null:
  representation==="segments"&&!raw.estimatedDistanceFromWatts&&!raw.estimatedDistanceFromPace500?positive(item.distanceMeters):null;
 const reps=representation==="segments"?positive(item.reps):null;
 const load=representation==="segments"?positive(item.weightKg):null;
 const quantity=type==="wall_ball"?reps:distance;
 const mode=context(w);
 const comparable=quantity!==null&&(!weighted.has(type)||load!==null)&&mode!=="race_unknown";
 return {workoutId:w.id,date:w.date,title:w.title||"Training",type,representation,index,seconds,distance,reps,load,mode,
  key:comparable?JSON.stringify([type,mode,representation,quantity,weighted.has(type)?load:null]):null};
}
export function stationHistory(workouts){
 const seen=new Set(),rows=[];
 for(const w of workouts){
  if(!w?.id||seen.has(w.id)||!/^\d{4}-\d{2}-\d{2}$/.test(w.date||""))continue;
  seen.add(w.id);
  if(w.rawPayload?.reviewContext?.reviewStatus==="excluded")continue;
  for(const type of STATION_TYPES){
   const segments=(w.segments||[]).filter(s=>s?.segmentType===type);
   const laps=(w.intervals||[]).filter(s=>s?.exerciseType===type);
   const representation=segments.length?"segments":"laps";
   (segments.length?segments:laps).forEach((item,index)=>{const entry=block(w,item,type,representation,index);if(entry)rows.push(entry);});
  }
 }
 return STATION_TYPES.map(type=>{
  const all=rows.filter(r=>r.type===type).sort((a,b)=>b.date.localeCompare(a.date)||String(a.workoutId).localeCompare(String(b.workoutId))||a.index-b.index);
  const latest=all[0]??null;
  // Do not treat repetitions in the same session or same calendar day as historical progress.
  const prior=latest?.key?all.filter(r=>r.key===latest.key&&r.date<latest.date):[];
  // One representative observation per earlier workout (first recorded block).
  const priorByWorkout=[...new Map([...prior].reverse().map(r=>[r.workoutId,r])).values()].sort((a,b)=>b.date.localeCompare(a.date));
  const previous=priorByWorkout[0]??null;
  const best=latest?.key?[latest,...priorByWorkout].reduce((a,c)=>c.seconds<a.seconds?c:a):null;
  return {type,count:all.length,sessions:new Set(all.map(r=>r.workoutId)).size,latest,previous,best,comparableSessions:latest?.key?1+priorByWorkout.length:0,recent:all.slice(0,12)};
 });
}

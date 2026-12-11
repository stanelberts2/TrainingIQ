// V1 logbook helpers. No performance classification changes.
export function filterLogbook(workouts, filters = {}) {
  const query = String(filters.query || "").trim().toLocaleLowerCase("nl");
  return workouts.filter(w => {
    const date = String(w.date || "");
    if (filters.from && date < filters.from) return false;
    if (filters.to && date > filters.to) return false;
    if (filters.type && String(w.workoutType || "general") !== filters.type) return false;
    return !query || [w.title, w.notes, w.workoutType].some(v => String(v || "").toLocaleLowerCase("nl").includes(query));
  });
}
export function localDateKey(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth()+1).padStart(2,"0"), String(date.getDate()).padStart(2,"0")].join("-");
}
export function daysUntil(date, today = localDateKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return null;
  const n = (Date.parse(date+"T00:00:00Z")-Date.parse(today+"T00:00:00Z"))/86400000;
  return Number.isFinite(n) ? n : null;
}
export function plannedComparison(plan, workouts) {
  const workout = workouts.find(w => String(w.id) === String(plan.completed_workout_id || ""));
  if (!workout) return { workout: null, minutesDelta: null, distanceDelta: null };
  const delta=(a,b)=>{const actual=measuredNumber(a),target=measuredNumber(b);return actual===null||target===null?null:actual-target;};
  return { workout, minutesDelta: delta(workout.durationMin,plan.duration_min), distanceDelta: delta(workout.distanceKm,plan.distance_km) };
}

export function monthGrid(month) {
  if(!/^\d{4}-\d{2}$/.test(month||""))return [];
  const [y,m]=month.split("-").map(Number);
  if(m<1||m>12)return [];
  const first=new Date(y,m-1,1);
  first.setDate(1-(first.getDay()+6)%7);
  return Array.from({length:42},(_,i)=>{const d=new Date(first);d.setDate(first.getDate()+i);return localDateKey(d);});
}
export function shiftDate(date, days) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date||""))return "";
  const d=new Date(date+"T12:00:00Z");
  if(!Number.isFinite(d.getTime()))return "";
  d.setUTCDate(d.getUTCDate()+days);
  return d.toISOString().slice(0,10);
}
export function weekMonday(date) {
  const d=new Date(date+"T12:00:00Z");
  return Number.isFinite(d.getTime())?shiftDate(date,-((d.getUTCDay()+6)%7)):"";
}
export function goalProgress(goal) {
  if(goal.status==="achieved")return 100;
  const values=[goal.baseline_value,goal.current_value,goal.target_value];
  if(values.some(v=>v==null||v===""||!Number.isFinite(Number(v))))return null;
  const [start,current,target]=values.map(Number);
  if(start===target)return current===target?100:null;
  return Math.round(Math.max(0,Math.min(1,(current-start)/(target-start)))*100);
}
export function nextWeekCopies(rows, selectedDate) {
  const start=weekMonday(selectedDate);
  if(!start)return [];
  const end=shiftDate(start,7);
  return rows.filter(r=>r.session_date>=start&&r.session_date<end).map(r=>({
    title:r.title, session_date:shiftDate(r.session_date,7), sport:r.sport,
    phase:r.phase, duration_min:r.duration_min, distance_km:r.distance_km,
    notes:r.notes||"", completed_workout_id:null
  })).filter(p=>!rows.some(r=>r.session_date===p.session_date&&r.title===p.title&&r.sport===p.sport));
}

// Only propose an unambiguous one-to-one same-day, same-sport match.
// Never overwrite manual links or silently classify a workout as completed.
export function suggestPlanMatches(plans, workouts, today=localDateKey()) {
  const used=new Set(plans.filter(p=>p.completed_workout_id).map(p=>String(p.completed_workout_id)));
  const remaining=plans.filter(p=>!p.completed_workout_id&&p.session_date<=today&&["running","cycling","strength","hyrox"].includes(p.sport));
  const candidates=new Map();
  for(const p of remaining){
    const hits=workouts.filter(w=>w.id&&!used.has(String(w.id))&&w.date===p.session_date&&w.sport===p.sport&&Number(w.durationMin)>0&&
      (p.duration_min==null||Number(p.duration_min)<=0||Math.abs(Number(w.durationMin)-Number(p.duration_min))<=Math.max(10,Number(p.duration_min)*0.25))&&
      (p.distance_km==null||Number(p.distance_km)<=0||Number(w.distanceKm)>0&&Math.abs(Number(w.distanceKm)-Number(p.distance_km))<=Math.max(0.5,Number(p.distance_km)*0.25)));
    candidates.set(p.id,hits);
  }
  const occurrences=new Map();
  for(const hits of candidates.values())for(const w of hits)occurrences.set(String(w.id),(occurrences.get(String(w.id))||0)+1);
  return remaining.flatMap(p=>{const hits=candidates.get(p.id);return hits.length===1&&occurrences.get(String(hits[0].id))===1?[{plan:p,workout:hits[0]}]:[];});
}

// A portable snapshot of user-owned workspace records, never auth credentials.
// Restoring is additive: only original UUIDs and whitelisted fields are accepted.
export const BACKUP_FORMAT="trainingiq-v1-backup";
const RESTORE_COLUMNS={
 plans:["id","title","session_date","sport","phase","duration_min","distance_km","completed_workout_id","notes","created_at"],
 goals:["id","title","sport","segment_type","metric_name","target_value","target_unit","baseline_value","current_value","due_date","status","notes","created_at"],
 records:["id","workout_id","segment_type","metric_name","metric_value","metric_unit","achieved_at","source","notes","created_at"],
 knowledge:["id","title","category","source_url","published_on","summary","takeaways","context_pack","created_at"],
 logbook:["workout_id","note","training_type"]
};
export function prepareWorkspaceRestore(backup,uid,existingWorkoutIds){
 if(!uid||backup?.format!==BACKUP_FORMAT||backup.ownerId!==uid)throw Error("Dit is geen TrainingIQ-back-up van dit account.");
 const ids=new Set(existingWorkoutIds.map(String));
 const result={};let skippedNotes=0;
 for(const [key,columns] of Object.entries(RESTORE_COLUMNS)){
  if(!Array.isArray(backup[key])||backup[key].length>10000)throw Error("Ongeldige back-up: "+key);
  result[key]=[];
  const seen=new Set();
  for(const item of backup[key]){
   if(!item||typeof item!=="object"||Array.isArray(item))throw Error("Ongeldige rij: "+key);
   if(item.user_id!=null&&item.user_id!==uid)throw Error("Back-up bevat gegevens van een ander account.");
   const id=key==="logbook"?item.workout_id:item.id;
   if(typeof id!=="string"||!id||(key!=="logbook"&&!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)))throw Error("Ongeldig record-ID: "+key);
   if(seen.has(id))throw Error("Dubbel record-ID: "+key);
   seen.add(id);
   if(key==="logbook"&&!ids.has(id)){skippedNotes++;continue;}
   const row={user_id:uid};
   for(const k of columns)if(Object.hasOwn(item,k)){const v=item[k];if(v!==null&&typeof v!=="string"&&typeof v!=="number")throw Error("Ongeldige waarde: "+k);row[k]=v;}
   for(const field of ["completed_workout_id","workout_id"])if(key!=="logbook"&&row[field]&&!ids.has(String(row[field])))row[field]=null;
   result[key].push(row);
  }
 }
 return {rows:result,skippedNotes};
}

const measuredNumber=value=>(typeof value==="number"||typeof value==="string"&&value.trim())&&Number.isFinite(Number(value))&&Number(value)>=0?Number(value):null;
export function planPeriodReview(plans,workouts,from,to,today=localDateKey()){
 const dueEnd=to<today?to:today;
 const selected=plans.filter(p=>p.session_date>=from&&p.session_date<=to);
 const due=selected.filter(p=>p.session_date<=dueEnd);
 const workoutMap=new Map(workouts.filter(w=>w.id).map(w=>[String(w.id),w]));
 const linkedCounts=new Map();
 for(const p of plans)if(p.completed_workout_id){const id=String(p.completed_workout_id);linkedCounts.set(id,(linkedCounts.get(id)||0)+1);}
 const matched=[],conflicts=[];
 for(const p of due){
  if(!p.completed_workout_id)continue;
  const id=String(p.completed_workout_id),w=workoutMap.get(id);
  if(!w||linkedCounts.get(id)!==1||w.date>today){conflicts.push(p);continue;}
  matched.push({plan:p,workout:w});
 }
 const metric=(rows,key)=>{const values=rows.map(r=>measuredNumber(r[key])).filter(v=>v!==null);return {total:values.length?values.reduce((n,v)=>n+v,0):null,count:values.length};};
 const paired=(target,actual)=>{
  const pairs=matched.map(({plan,workout})=>[measuredNumber(plan[target]),measuredNumber(workout[actual])]).filter(([a,b])=>a!==null&&b!==null);
  return {count:pairs.length,planned:pairs.length?pairs.reduce((n,p)=>n+p[0],0):null,actual:pairs.length?pairs.reduce((n,p)=>n+p[1],0):null};
 };
 const sports=[...new Set(due.map(p=>p.sport))].sort().map(sport=>({sport,planned:due.filter(p=>p.sport===sport).length,linked:matched.filter(p=>p.plan.sport===sport).length}));
 return {from,to,planned:selected.length,due:due.length,future:selected.length-due.length,linked:matched.length,unlinked:due.length-matched.length-conflicts.length,conflicts:conflicts.length,
  plannedMinutes:metric(due,"duration_min"),plannedKm:metric(due,"distance_km"),minutes:paired("duration_min","durationMin"),km:paired("distance_km","distanceKm"),sports};
}

// Display projection only. Never copy native sessions into workouts or infer
// a link from title, timestamp, sport, or a coincidentally equal provider ID.
const strengthDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Amsterdam" });
const exactId = value => String(value ?? "").trim();
export function projectStrengthLogbook(workouts, history) {
  if (!history.length) return workouts;
  const links = new Map(), pending = [], seen = new Set();
  const byId = new Map(), byGarmin = new Map();
  const index = (map, key, workout) => {
    if (!key) return;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(workout);
  };
  for (const w of workouts) {
    index(byId, exactId(w.id), w);
    if (w.source === "garmin" && w.sport === "strength") index(byGarmin, exactId(w.externalId), w);
  }
  for (const session of history) {
    const id = exactId(session?.id);
    const started = Date.parse(session?.started_at);
    if (!id || seen.has(id) || !Number.isFinite(started) || !Number.isFinite(Date.parse(session.finished_at))) continue;
    seen.add(id);
    const date = strengthDay.format(new Date(started));
    const title = String(session.title || "").trim() || "Krachttraining";
    const garminId = exactId(session.garmin_activity_id);
    const candidates = new Set([...(byId.get(id) || []), ...(byGarmin.get(garminId) || [])]);
    const linked = candidates.size === 1 ? exactId(candidates.values().next().value.id) : "";
    if (linked) links.set(linked, (links.get(linked) || 0) + 1);
    pending.push({ id, date, title, linked, session });
  }
  const overlays = new Map(), extra = [];
  for (const { id, date, title, linked, session } of pending) {
    if (linked && links.get(linked) === 1) overlays.set(linked, { title, strengthSession:session });
    else extra.push({ id:"native-strength:" + id, date, title, sport:"strength", workoutType:"strength", strengthSession:session });
  }
  return [...workouts.map(w => {
    const overlay = overlays.get(exactId(w.id));
    return overlay ? {...w, ...overlay, notes:[w.title,w.notes].filter(Boolean).join(" ")} : w;
  }), ...extra];
}

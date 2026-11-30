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
  return { workout, minutesDelta: plan.duration_min == null ? null : Number(workout.durationMin || 0)-Number(plan.duration_min), distanceDelta: plan.distance_km == null ? null : Number(workout.distanceKm || 0)-Number(plan.distance_km) };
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

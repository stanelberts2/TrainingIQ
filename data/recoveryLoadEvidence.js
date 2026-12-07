import {num,mean,shiftDay,between} from "./v2Helpers.js";
const finite=(v,min,max)=>{const n=num(v);return n!==null&&n>=min&&n<=max?n:null;};
const median=values=>{const a=[...values].sort((a,b)=>a-b),i=Math.floor(a.length/2);return a.length?(a.length%2?a[i]:(a[i-1]+a[i])/2):null;};
export function recoveryEvidence(rows,end){const unique=[...new Map(rows.map(r=>[r.calendar_date,r])).values()];const prior=between(unique,shiftDay(end,-28),shiftDay(end,-1));const current=unique.find(r=>r.calendar_date===end);const h=prior.map(r=>finite(r.hrv_ms,1,300)).filter(v=>v!==null);const center=median(h),mad=center===null?null:median(h.map(v=>Math.abs(v-center)));const sleep=between(unique,shiftDay(end,-6),end).map(r=>finite(r.sleep_minutes,1,1440)).filter(v=>v!==null);const resting=prior.map(r=>finite(r.resting_hr_bpm,25,120)).filter(v=>v!==null);return {baselineN:h.length,baseline:h.length>=14?center:null,band:h.length>=14?[Math.max(0,center-2*1.4826*mad),center+2*1.4826*mad]:null,currentHrv:finite(current?.hrv_ms,1,300),sleepN:sleep.length,sleepMean:mean(sleep),restingN:resting.length,restingBaseline:resting.length>=14?median(resting):null,currentResting:finite(current?.resting_hr_bpm,25,120)};}
export function measuredLoad(rows){
 const byId=new Map();
 for(const row of rows){
  if(!row.id)continue;
  if(!byId.has(row.id))byId.set(row.id,new Set());
  const load=finite(row.intervals_load,0,100000);
  if(load!==null)byId.get(row.id).add(load);
 }
 // Repeated rows may fill an absent value, but conflicting measurements are not resolved by input order.
 const loads=[...byId.values()].filter(values=>values.size===1).map(values=>values.values().next().value);
 return {sessions:byId.size,measured:loads.length,missing:byId.size-loads.length,observed:loads.length?loads.reduce((a,b)=>a+b,0):null,complete:byId.size>0&&loads.length===byId.size};
}
export function loadWindows(rows,end){const acute=measuredLoad(between(rows,shiftDay(end,-6),end,"date"));const chronic=measuredLoad(between(rows,shiftDay(end,-27),end,"date"));return {acute,chronic,weeklyChronic:chronic.complete?chronic.observed/4:null};}
export function monthlyProgress(rows,end,months=3){
 const buckets=[],date=new Date(end+"T12:00:00Z");
 for(let i=months-1;i>=0;i--){
  const month=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()-i,1)).toISOString().slice(0,7);
  const sports=new Map();
  for(const row of rows){
   if(!row.id||typeof row.date!=="string"||row.date>end||!row.date.startsWith(month))continue;
   if(!sports.has(row.sport))sports.set(row.sport,[]);
   sports.get(row.sport).push(row);
  }
  for(const sport of [...sports.keys()].sort()){
   const source=sports.get(sport),items=[...new Map(source.map(r=>[r.id,r])).values()];
   const duration=items.map(r=>finite(r.duration_min,1,100000)).filter(v=>v!==null);
   const distance=items.map(r=>finite(r.distance_km,0,10000)).filter(v=>v!==null);
   buckets.push({month,sport,minutes:duration.length?duration.reduce((a,b)=>a+b,0):null,durationN:duration.length,km:distance.length?distance.reduce((a,b)=>a+b,0):null,distanceN:distance.length,...measuredLoad(source)});
  }
 }
 return buckets;
}
export function cyclingEvidence(rows,end){const candidates=[...new Map(between(rows,shiftDay(end,-89),end,"date").filter(r=>r.id&&r.sport==="cycling").map(r=>[r.id,r])).values()].map(r=>({...r,hr:finite(r.avg_hr,35,230),minutes:finite(r.duration_min,1,600),km:finite(r.distance_km,.1,1000)}));const valid=candidates.filter(r=>r.hr!==null&&r.minutes!==null&&r.km!==null);return {sessions:candidates.length,withHr:candidates.filter(r=>r.hr!==null).length,withDistance:valid.length,minutes:valid.length?valid.reduce((a,b)=>a+b.minutes,0):null,km:valid.length?valid.reduce((a,b)=>a+b.km,0):null,rows:[...valid].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,20).map(r=>({...r,speed:r.km/(r.minutes/60)}))};}

// Descriptive ride history: no inferred watts, device equivalence or fitness trend.
export function cyclingPowerHistory(rows, start, end) {
 const rides = new Map();
 for (const row of between(rows, start, end, "date")) {
  if (!row.id || row.sport !== "cycling") continue;
  const watts = row.strava_avg_watts;
  const measured = row.strava_device_watts === true && typeof watts === "number" && Number.isFinite(watts) && watts > 0;
  const context = row.strava_trainer === true || row.strava_sport_type === "VirtualRide" ? "Indoor"
   : row.strava_trainer === false && row.strava_sport_type === "Ride" ? "Buiten" : "Onbekend";
  const ride = rides.get(row.id) || {observations: new Map()};
  if (measured) ride.observations.set(JSON.stringify([row.date, watts, context]), {
   date: row.date, title: row.title, watts, context
  });
  rides.set(row.id, ride);
 }
 const history = [...rides.values()].filter(r => r.observations.size === 1)
  .map(r => r.observations.values().next().value).sort((a,b) => b.date.localeCompare(a.date));
 return {sessions: rides.size, measured: history.length, rows: history.slice(0,20)};
}

/** Recovery and workload side by side, anchored to today's Amsterdam date.
 * An absent day is not a rest day or a zero-valued sensor reading.
 */
export function recoveryTrainingReview(recovery,workouts,end){
 const start=shiftDay(end,-13),rows=[];
 for(let day=start;day<=end;day=shiftDay(day,1)){
  const measurements=recovery.filter(r=>r.calendar_date===day);
  const dailyMetric=(key,min,max)=>{
   const values=[...new Set(measurements.map(r=>finite(r[key],min,max)).filter(v=>v!==null))];
   return values.length===1?values[0]:null;
  };
  const load=measuredLoad(workouts.filter(w=>w.date===day));
  rows.push({date:day,hrv:dailyMetric("hrv_ms",1,300),sleep:dailyMetric("sleep_minutes",1,1440),resting:dailyMetric("resting_hr_bpm",25,120),...load});
 }
 const period=(days)=>{
  const metric=key=>{const values=days.map(d=>d[key]).filter(v=>v!==null);return {count:values.length,mean:mean(values)};};
  return {start:days[0].date,end:days.at(-1).date,hrv:metric("hrv"),sleep:metric("sleep"),resting:metric("resting"),load:measuredLoad(workouts.filter(w=>w.date>=days[0].date&&w.date<=days.at(-1).date))};
 };
 const previous=period(rows.slice(0,7)),recent=period(rows.slice(7));
 const delta=key=>recent[key].count===7&&previous[key].count===7?recent[key].mean-previous[key].mean:null;
 return {rows,previous,recent,deltas:{hrv:delta("hrv"),sleep:delta("sleep"),resting:delta("resting")}};
}

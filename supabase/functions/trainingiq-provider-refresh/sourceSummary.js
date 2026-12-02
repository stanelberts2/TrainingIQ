// Keep independent source snapshots. No GPS, raw source payload, or changes to legacy workouts.
const str=(v,max=200)=>typeof v==="string"?v.slice(0,max):null;
const num=(v,min=0,max=Infinity)=>v!==null&&v!==undefined&&v!==""&&typeof v!=="boolean"&&Number.isFinite(Number(v))&&Number(v)>=min&&Number(v)<=max?Number(v):null;
function localDate(value){const s=String(value??"");const m=/^(\d{4}-\d{2}-\d{2})(?:T| |$)/.exec(s);if(!m)return null;const t=Date.parse(m[1]+"T00:00:00Z");return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===m[1]?m[1]:null;}
export function normalizeStrava(a){
 const id=String(a?.id??""),date=localDate(a?.start_date_local);
 if(!/^\d{1,24}$/.test(id)||!date)return null;
 return {activity_id:id,activity_date:date,start_local:str(a.start_date_local,40),title:str(a.name),sport:str(a.sport_type??a.type,80),duration_seconds:num(a.moving_time),distance_m:num(a.distance),avg_hr:num(a.average_heartrate,30,240),load:null};
}
export function normalizeIntervals(a){
 const id=String(a?.id??a?.Id??a?.icu_activity_id??""),date=localDate(a?.start_date_local??a?.start_date??a?.date??a?.Date);
 if(!/^[A-Za-z0-9_-]{1,80}$/.test(id)||!date)return null;
 return {activity_id:id,activity_date:date,start_local:str(a.start_date_local??a.start_date,40),title:str(a.name??a.Name),sport:str(a.type??a.Type,80),
 duration_seconds:num(a.moving_time??a.elapsed_time),distance_m:num(a.distance??a.total_distance),avg_hr:num(a.average_heartrate??a.avg_hr,30,240),load:num(a.icu_training_load??a.training_load??a.load??a["Training Load"])};
}
export function deduplicate(rows){const ids=new Map();for(const r of rows)if(r)ids.set(r.activity_id,r);return [...ids.values()];}
export function recentRange(now=new Date(),days=14){
 const end=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Amsterdam",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
 const start=new Date(Date.parse(end+"T12:00:00Z")-days*86400000).toISOString().slice(0,10);
 return {start,end};
}

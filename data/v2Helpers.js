export function amsterdamDay(now=new Date()){return new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Amsterdam",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);}
export function shiftDay(day,offset){return new Date(Date.parse(day+"T12:00:00Z")+offset*86400000).toISOString().slice(0,10);}
export function num(v){return v===null||v===undefined||v===""||typeof v==="boolean"||!Number.isFinite(Number(v))?null:Number(v);}
export function mean(values){const a=values.map(num).filter(v=>v!==null);return a.length?a.reduce((s,v)=>s+v,0)/a.length:null;}
export function between(rows,start,end,key="calendar_date"){return rows.filter(r=>typeof r[key]==="string"&&r[key]>=start&&r[key]<=end);}
export function dailySeries(rows,key,start,end){const map=new Map(rows.map(r=>[r.calendar_date,num(r[key])]));const a=[];for(let d=start;d<=end&&a.length<366;d=shiftDay(d,1))a.push({date:d,value:map.get(d)??null});return a;}
export function summary(rows){const d=rows.map(r=>num(r.duration_min)).filter(v=>v!==null&&v>=0),k=rows.map(r=>num(r.distance_km)).filter(v=>v!==null&&v>0);return {count:rows.length,minutes:d.length?d.reduce((a,b)=>a+b,0):null,km:k.length?k.reduce((a,b)=>a+b,0):null,durationCount:d.length,distanceCount:k.length};}
export function volumeBins(rows,start,end){const a=[];for(let d=start;d<=end&&a.length<54;d=shiftDay(d,7)){const r=between(rows,d,shiftDay(d,6)<end?shiftDay(d,6):end,"date");a.push({date:d,...summary(r)});}return a;}
export function lastMeasurement(rows,key){for(const r of [...rows].sort((a,b)=>b.calendar_date.localeCompare(a.calendar_date))){const value=num(r[key]);if(value!==null)return {date:r.calendar_date,value};}return null;}

// Conservative read-only duplicate handling. Keep both originals in the database.
export function exactCrossSourceDuplicates(rows){
 const groups=new Map(), pairs=[], hidden=new Set();
 const value=(r,snake,camel)=>r[snake]??r[camel];
 const allowed=new Set(["manual","strava","garmin"]);
 for(const r of rows){
  const time=String(value(r,"start_time","startTime")??"");
  if(!r.id||!r.date||!r.sport||!allowed.has(r.source)||!/^\d{2}:\d{2}:\d{2}(?:\.0+)?$/.test(time)||time.startsWith("00:00:00"))continue;
  const key=[r.user_id??r.userId??"",r.date,r.sport,time.slice(0,8)].join("|");
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(r);
 }
 for(const group of groups.values()){
  if(group.length!==2)continue;
  const [a,b]=group;if(a.id===b.id||a.source===b.source)continue;
  const da=num(value(a,"duration_min","durationMin")),db=num(value(b,"duration_min","durationMin"));
  const ka=num(value(a,"distance_km","distanceKm")),kb=num(value(b,"distance_km","distanceKm"));
  if(da===null||db===null||da<=0||db<=0||Math.abs(da-db)>1||ka===null||kb===null||ka<0||kb<0||Math.abs(ka-kb)>0.020000001)continue;
  if((ka===0)!==(kb===0)||((a.sport==="running"||a.sport==="hyrox")&&ka<=0))continue;
  const detail=r=>(r.workout_segments??r.segments??[]).length;
  const primary=detail(a)!==detail(b)?(detail(a)>detail(b)?a:b):a.source==="strava"?a:b.source==="strava"?b:a.source==="garmin"?a:b;
  const secondary=primary===a?b:a;hidden.add(secondary.id);pairs.push({primary,secondary});
 }
 return {rows:rows.filter(r=>!hidden.has(r.id)),pairs};
}

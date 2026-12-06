export function amsterdamDay(now=new Date()){return new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Amsterdam",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);}
export function shiftDay(day,offset){return new Date(Date.parse(day+"T12:00:00Z")+offset*86400000).toISOString().slice(0,10);}
export function num(v){if(typeof v!=="number"&&(typeof v!=="string"||!v.trim()))return null;const n=Number(v);return Number.isFinite(n)?n:null;}
export function mean(values){const a=values.map(num).filter(v=>v!==null);return a.length?a.reduce((s,v)=>s+v,0)/a.length:null;}
export function between(rows,start,end,key="calendar_date"){return rows.filter(r=>typeof r[key]==="string"&&r[key]>=start&&r[key]<=end);}
// Anchor to the newest evidence, not the newest qualifying result. Clamp
// month ends so a period ending on the 31st does not silently skip days.
export function recentCalendarMonths(rows,months){
 if(!Number.isInteger(months)||months<1)return [];
 const valid=rows.filter(r=>typeof r.date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(r.date)&&Number.isFinite(Date.parse(r.date)));
 const end=valid.reduce((last,r)=>r.date>last?r.date:last,"");
 if(!end)return [];
 const cutoff=new Date(end+"T12:00:00Z");
 const day=cutoff.getUTCDate();cutoff.setUTCDate(1);cutoff.setUTCMonth(cutoff.getUTCMonth()-months);
 const lastDate=new Date(Date.UTC(cutoff.getUTCFullYear(),cutoff.getUTCMonth()+1,0)).getUTCDate();
 cutoff.setUTCDate(Math.min(day,lastDate));
 const start=cutoff.toISOString().slice(0,10);
 return valid.filter(r=>r.date>start&&r.date<=end);
}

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
  const key=[r.user_id??r.userId??"",r.date,classifyV2Workout(r).sport,time.slice(0,8)].join("|");
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(r);
 }
 for(const group of groups.values()){
  if(group.length!==2)continue;
  const [a,b]=group;if(a.id===b.id||a.source===b.source)continue;
  const da=num(value(a,"duration_min","durationMin")),db=num(value(b,"duration_min","durationMin"));
  const ka=num(value(a,"distance_km","distanceKm")),kb=num(value(b,"distance_km","distanceKm"));
  if(da===null||db===null||da<=0||db<=0||Math.abs(da-db)>1||ka===null||kb===null||ka<0||kb<0||Math.abs(ka-kb)>0.020000001)continue;
  if((ka===0)!==(kb===0)||(classifyV2Workout(a).sport==="running"&&ka<=0))continue;
  const detail=r=>(r.workout_segments??r.segments??[]).length;
  const primary=detail(a)!==detail(b)?(detail(a)>detail(b)?a:b):a.source==="strava"?a:b.source==="strava"?b:a.source==="garmin"?a:b;
  const secondary=primary===a?b:a;hidden.add(secondary.id);pairs.push({primary,secondary});
 }
 return {rows:rows.filter(r=>!hidden.has(r.id)),pairs};
}

// Display classification only: never rewrites source records or legacy performance analyses.
export function classifyV2Workout(row){
 const title=String(row.title??"").toLowerCase();
 const type=String(row.workout_type??row.workoutType??"").toLowerCase();
 const text=(title+" "+type).replace(/[_-]/g," ");
 const sport=row.sport||"other";
 const compromised=/\bcompromis(?:e|ed|ing|sed)\b/.test(text);
 const hybrid=sport==="hyrox"||/\bhyrox\b/.test(text)||compromised;
 if(hybrid){
  const sim=/\b(?:sim|simulation|simulatie)\b/.test(text);
  const race=/\b(?:wedstrijd|competition|doubles? open|duo open|solo open|men open|women open)\b/.test(text)||/\bhyrox\b.*\brace\b/.test(text)&&!/\brace\s*pace\b/.test(text);
  return {sport:"hyrox",label:compromised?"Compromised running":sim?"HYROX-simulatie":race?"HYROX-wedstrijd":"HYROX-training"};
 }
 if(sport==="running"){
  const qualityLabel=s=>{
   if(/\b(?:race\s*pace|wedstrijdtempo|rp)\b/.test(s))return "Race pace";
   if(/\b(?:threshold|treshold|drempel|over\s*unders?)\b/.test(s))return "Threshold";
   if(/\b(?:vo[2₂]\s*max|vo[2₂]|v02\s*max|v02)\b/.test(s))return "VO2max";
   return null;
  };
  // Explicit session titles outrank old or provider-inferred subtype tags.
  const quality=qualityLabel(title.replace(/[_-]/g," "))??qualityLabel(type.replace(/[_-]/g," "));
  if(quality)return {sport,label:quality};
  if(/\b(?:intervals?|intervallen)\b/.test(text))return {sport,label:"Interval · intensiteit controleren"};
  if(/\b(?:z2|zone\s*2|easy\s+run|long\s*run)\b/.test(text)){
   const hr=num(row.avg_hr??row.avgHr);
   return {sport,label:hr===null||hr<=0?"Easy/Z2 · hartslag ontbreekt":hr>150?"Easy/Z2 · hartslag controleren":"Easy/Z2"};
  }
  if(/\btempo\b/.test(text))return {sport,label:"Tempo · intensiteit controleren"};
 }
 return {sport,label:String(row.workout_type??row.workoutType??"—")};
}

export function v2SourceQuality(rows){
 const running=rows.filter(r=>classifyV2Workout(r).sport==="running");
 return {
  missingDuration:rows.filter(r=>!(num(r.duration_min??r.durationMin)>0)),
  missingRunningDistance:running.filter(r=>!(num(r.distance_km??r.distanceKm)>0)),
  missingRunningHr:running.filter(r=>{const hr=num(r.avg_hr??r.avgHr);return hr===null||hr<35||hr>230;})
 };
}

export function fitCoverageSummary(rows){
 return {
  total:rows.length,
  streams:rows.filter(r=>r.stream_status==="complete").length,
  missingStreams:rows.filter(r=>r.stream_status!=="complete").length,
  laps:rows.filter(r=>r.fit_status==="complete"&&num(r.lap_count)>0).length,
  noLaps:rows.filter(r=>r.fit_status==="no_laps").length,
  matched:rows.filter(r=>r.match_status==="matched").length,
  unresolved:rows.filter(r=>["ambiguous","distance_conflict"].includes(r.match_status)).length,
  garminOnly:rows.filter(r=>r.match_status==="garmin_only").length
 };
}

export function amsterdamDay(now=new Date()){return new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Amsterdam",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);}
export function shiftDay(day,offset){return new Date(Date.parse(day+"T12:00:00Z")+offset*86400000).toISOString().slice(0,10);}
export function num(v){return v===null||v===undefined||v===""||typeof v==="boolean"||!Number.isFinite(Number(v))?null:Number(v);}
export function mean(values){const a=values.map(num).filter(v=>v!==null);return a.length?a.reduce((s,v)=>s+v,0)/a.length:null;}
export function between(rows,start,end,key="calendar_date"){return rows.filter(r=>typeof r[key]==="string"&&r[key]>=start&&r[key]<=end);}
export function dailySeries(rows,key,start,end){const map=new Map(rows.map(r=>[r.calendar_date,num(r[key])]));const a=[];for(let d=start;d<=end&&a.length<366;d=shiftDay(d,1))a.push({date:d,value:map.get(d)??null});return a;}
export function summary(rows){const d=rows.map(r=>num(r.duration_min)).filter(v=>v!==null&&v>=0),k=rows.map(r=>num(r.distance_km)).filter(v=>v!==null&&v>0);return {count:rows.length,minutes:d.length?d.reduce((a,b)=>a+b,0):null,km:k.length?k.reduce((a,b)=>a+b,0):null,durationCount:d.length,distanceCount:k.length};}
export function volumeBins(rows,start,end){const a=[];for(let d=start;d<=end&&a.length<54;d=shiftDay(d,7)){const r=between(rows,d,shiftDay(d,6)<end?shiftDay(d,6):end,"date");a.push({date:d,...summary(r)});}return a;}
export function lastMeasurement(rows,key){for(const r of [...rows].sort((a,b)=>b.calendar_date.localeCompare(a.calendar_date))){const value=num(r[key]);if(value!==null)return {date:r.calendar_date,value};}return null;}

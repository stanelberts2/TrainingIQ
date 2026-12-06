// Read-only presentation of Garmin configuration. A zone floor is inclusive; max HR is a setting, not a hard cap.
const valid=n=>typeof n==="number"&&Number.isFinite(n)&&n>0;
export function zoneRows(config){
 const floors=config?.zone_floors;
 if(!Array.isArray(floors)||floors.length!==5||!floors.every(valid)||!floors.every((n,i)=>i===0||n>floors[i-1]))return [];
 return floors.map((floor,i)=>({zone:i+1,lower:Math.ceil(floor),upper:i===4?null:Math.ceil(floors[i+1])-1}));
}
export function zoneForSport(configs,sport){
 if(!Array.isArray(configs))return null;
 const wanted=sport==="cycling"?["CYCLING"]:sport==="running"?["RUNNING","DEFAULT"]:["DEFAULT"];
 for(const s of wanted){const c=configs.find(x=>x?.sport===s&&zoneRows(x).length===5);if(c)return c;}
 return null;
}

/** Group source settings by observed calendar day, never average conflicting values.
 * Settings are not a physiological test and must never overwrite the lab reference.
 */
export function thresholdSettingHistory(rows,sport="running"){
 const days=new Map();
 const positive=v=>(typeof v==="number"||typeof v==="string"&&v.trim())&&Number.isFinite(Number(v))&&Number(v)>0?Number(v):null;
 for(const r of rows){
  if(r.sport!==sport||!/^\d{4}-\d{2}-\d{2}$/.test(r.date||""))continue;
  if(!days.has(r.date))days.set(r.date,{date:r.date,hr:new Set(),pace:new Set(),observations:0});
  const day=days.get(r.date),hr=positive(r.lthr_bpm),pace=positive(r.threshold_pace_sec_km);
  if(hr!==null&&hr>=35&&hr<=230)day.hr.add(hr);
  if(pace!==null)day.pace.add(pace);
  day.observations++;
 }
 const result=[...days.values()].sort((a,b)=>a.date.localeCompare(b.date)).map(d=>({date:d.date,observations:d.observations,hr:[...d.hr].sort((a,b)=>a-b),pace:[...d.pace].sort((a,b)=>a-b)}));
 return {days:result,observations:result.reduce((n,r)=>n+r.observations,0),conflictDays:result.filter(r=>r.hr.length>1||r.pace.length>1).length};
}

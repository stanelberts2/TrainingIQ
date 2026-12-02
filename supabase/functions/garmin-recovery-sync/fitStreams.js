// SDK output is scaled to FIT profile units. Keep only allowlisted, non-location metrics.
const num=(v,min,max)=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max?v:null;
const stamp=v=>v instanceof Date&&Number.isFinite(v.getTime())?v.getTime():null;
export function normalizeFitStreams(records=[],events=[]){
 if(!Array.isArray(records)||!Array.isArray(events))throw Error("invalid_fit");
 if(records.length>50000||events.length>5000)throw Error("too_large");
 const times=records.map(r=>stamp(r.timestamp)).filter(t=>t!==null);
 const eventTimes=events.filter(e=>e.event==="timer").map(e=>stamp(e.timestamp)).filter(t=>t!==null);
 const base=Math.min(...times,...eventTimes);
 const coverage={},points=[],timer_events=[];
 for(const r of records){
  const t=stamp(r.timestamp);if(t===null)continue;
  const p={t:(t-base)/1000};
  const fields={hr:num(r.heartRate,30,240),speed_mps:num(r.enhancedSpeed??r.speed,0,100),distance_m:num(r.distance,0,2000000),
   cadence_rpm:num(r.cadence,0,300),fractional_cadence_rpm:num(r.fractionalCadence,0,1),power_w:num(r.power,0,4000),
   altitude_m:num(r.enhancedAltitude??r.altitude,-500,10000),temperature_c:num(r.temperature,-60,100),
   vertical_oscillation_mm:num(r.verticalOscillation,0,300),ground_contact_ms:num(r.stanceTime,0,2000),
   ground_contact_balance_pct:num(r.stanceTimeBalance,0,100),step_length_mm:num(r.stepLength,0,4000),
   vertical_ratio_pct:num(r.verticalRatio,0,100),respiration_brpm:num(r.enhancedRespirationRate??r.respirationRate,0,150)};
  for(const [k,v] of Object.entries(fields))if(v!==null){p[k]=v;coverage[k]=(coverage[k]||0)+1;}
  points.push(p);
 }
 for(const e of events){const t=stamp(e.timestamp);if(e.event!=="timer"||t===null||!["start","stop","stopAll","stopDisable","stopDisableAll","stop_all","stop_disable","stop_disable_all"].includes(e.eventType))continue;timer_events.push({t:(t-base)/1000,type:e.eventType});}
 points.sort((a,b)=>a.t-b.t);timer_events.sort((a,b)=>a.t-b.t);
 return {status:points.length?"complete":"no_records",points,timer_events,coverage};
}

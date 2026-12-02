import {GARMIN_BASE} from "../garmin-connection-check/garminCore.js";
const num=v=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=240?v:null;
export function normalizeZones(payload){
 const rows=Array.isArray(payload)?payload:Array.isArray(payload?.data)?payload.data:null;
 if(!rows||rows.length>50)throw Error("invalid_response");
 return rows.filter(r=>r&&typeof r==="object"&&!Array.isArray(r)).map(r=>({
  sport:typeof r.sport==="string"?r.sport.slice(0,100):null,
  training_method:typeof r.trainingMethod==="string"?r.trainingMethod.slice(0,100):null,
  resting_hr_used:num(r.restingHeartRateUsed),
  max_hr_used:num(r.maxHeartRateUsed),
  lactate_threshold_hr_used:num(r.lactateThresholdHeartRateUsed),
  zone_floors:[r.zone1Floor,r.zone2Floor,r.zone3Floor,r.zone4Floor,r.zone5Floor].map(num)
 }));
}
export async function fetchGarminZones(token,fetcher=fetch){
 try{
  const r=await fetcher(GARMIN_BASE+"/biometric-service/heartRateZones/v2",{headers:{Authorization:"Bearer "+token,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(8000)});
  if(!r.ok)return {status:"unavailable",zones:[],httpStatus:r.status};
  const text=await r.text();if(text.length>100000)return {status:"invalid_response",zones:[]};
  try{const zones=normalizeZones(JSON.parse(text));return {status:zones.length?"complete":"invalid_response",zones};}
  catch{return {status:"invalid_response",zones:[]};}
 }catch{return {status:"network_error",zones:[]};}
}

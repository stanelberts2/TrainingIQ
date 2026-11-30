// Official Garmin Connect Personal API: fixed allowlist, no caller-supplied URLs.
export const GARMIN_BASE = "https://personal.connectapi.garmin.com";
export function dateRange(today,days=7) {
 const end=new Date(today+"T12:00:00Z");
 if(!Number.isFinite(end.getTime())||end.toISOString().slice(0,10)!==today||!Number.isInteger(days)||days<1||days>31)throw Error("invalid_date_range");
 const start=new Date(end);
 start.setUTCDate(start.getUTCDate()-days+1);
 return {startDate:start.toISOString().slice(0,10),endDate:today};
}
export function endpoints(today) {
 const {startDate,endDate}=dateRange(today);
 const query=new URLSearchParams({startDate,endDate}).toString();
 return [
 ["hrv","/hrv-service/hrv/daily/"+startDate+"/"+endDate],
 ["sleep","/sleep-service/sleep/dailySleepSummariesByDate?"+query],
 ["bodyBattery","/wellness-service/wellness/bodyBattery/reports/daily?"+query],
 ["dailySummary","/usersummary-service/v2/dailysummaries?"+query],
 ["vo2max","/metrics-service/metrics/maxmet/daily/"+startDate+"/"+endDate],
 ["heartRateZones","/biometric-service/heartRateZones/v2"],
 ];
}
export async function exchangeToken(key,fetcher=fetch) {
 if(typeof key!=="string"||!key.trim())return {status:"missing_secret"};
 const response=await fetcher(GARMIN_BASE+"/personalapitoken-service/personal-api/personal-api-key/token",{
  method:"POST",headers:{Authorization:"ApiKey "+key.trim(),Accept:"*/*"},redirect:"error",signal:AbortSignal.timeout(10000)
 });
 if(!response.ok)return {status:"token_rejected",httpStatus:response.status};
 const token=(await response.text()).trim();
 if(!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)||token.length>16000)return {status:"invalid_token_response"};
 return {status:"connected",token};
}
function payloadInfo(body){
 if(body==null)return {state:"empty",count:0};
 if(Array.isArray(body))return {state:body.length?"data":"empty",count:body.length};
 if(typeof body==="object"&&Array.isArray(body.data))return {state:body.data.length?"data":"empty",count:body.data.length};
 if(typeof body==="object")return {state:Object.keys(body).length?"data":"empty",count:null};
 return {state:"unexpected_response",count:null};
}
export async function probeGarmin(key,today,fetcher=fetch){
 let auth;
 try{auth=await exchangeToken(key,fetcher);}catch{return {status:"network_error",sources:[]};}
 if(auth.status!=="connected")return {...auth,sources:[]};
 const sources=[];
 // Sequential, bounded GET requests. Never return the raw payload or token.
 for(const [name,path] of endpoints(today)){
  try{
   const r=await fetcher(GARMIN_BASE+path,{headers:{Authorization:"Bearer "+auth.token,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(8000)});
   if(!r.ok){sources.push({name,state:"unavailable",httpStatus:r.status});if(r.status===429)break;continue;}
   if(r.status===204){sources.push({name,state:"empty",count:0});continue;}
   const body=await r.json();
   sources.push({name,...payloadInfo(body)});
  }catch{sources.push({name,state:"request_error"});}
 }
 return {status:"connected",range:dateRange(today),sources};
}

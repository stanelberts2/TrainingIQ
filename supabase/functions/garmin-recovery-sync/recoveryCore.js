import {GARMIN_BASE,exchangeToken} from "../garmin-connection-check/garminCore.js";
export const SOURCES=["hrv","sleep","bodyBattery","dailySummary","vo2max"];
export function rangeEndpoints(start,end){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end))throw Error("bad_range");
 const a=Date.parse(start+"T00:00:00Z"),b=Date.parse(end+"T00:00:00Z");
 if(!Number.isFinite(a)||!Number.isFinite(b)||b<a||b-a>27*86400000||new Date(a).toISOString().slice(0,10)!==start||new Date(b).toISOString().slice(0,10)!==end)throw Error("bad_range");
 const q=new URLSearchParams({startDate:start,endDate:end}).toString();
 return [["hrv","/hrv-service/hrv/daily/"+start+"/"+end],["sleep","/sleep-service/sleep/dailySleepSummariesByDate?"+q],["bodyBattery","/wellness-service/wellness/bodyBattery/reports/daily?"+q],["dailySummary","/usersummary-service/v2/dailysummaries?"+q],["vo2max","/metrics-service/metrics/maxmet/daily/"+start+"/"+end]];
}
export function splitDaily(payload,start,end,source){
 const records=Array.isArray(payload)?payload:Array.isArray(payload?.data)?payload.data:Array.isArray(payload?.hrvSummaries)?payload.hrvSummaries:Array.isArray(payload?.sleepSummaries)?payload.sleepSummaries:payload&&typeof payload==="object"?[payload]:[];
 const days=new Map();
 for(const r of records){
  if(!r||typeof r!=="object"||Array.isArray(r))continue;
  const add=(d,record)=>{
   if(typeof d!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(d)||d<start||d>end)return;
   if(!days.has(d))days.set(d,[]);
   days.get(d).push(record);
  };
  if(source==="vo2max"&&(Object.hasOwn(r,"generic")||Object.hasOwn(r,"cycling"))){
   for(const k of ["generic","cycling"])if(r[k]&&typeof r[k]==="object")add(r[k].calendarDate,{[k]:r[k]});
  }else add(r.calendarDate??r.date??r.calendar_date??r.hrvSummary?.calendarDate??r.dailySleepDTO?.calendarDate,r);
 }
 return [...days].map(([calendar_date,payload])=>({calendar_date,payload}));
}
export async function collectRecovery(key,start,end,save,fetcher=fetch,afterRecovery=null){
 const endpoints=rangeEndpoints(start,end);
 let auth;
 try{auth=await exchangeToken(key,fetcher);}catch{return {status:"network_error",sources:[]};}
 if(auth.status!=="connected")return {...auth,sources:[]};
 const sources=[];
 for(const [source,path] of endpoints){
  try{
   const r=await fetcher(GARMIN_BASE+path,{headers:{Authorization:"Bearer "+auth.token,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(12000)});
   if(!r.ok){sources.push({source,state:"unavailable",httpStatus:r.status});if([401,429].includes(r.status))break;continue;}
   if(r.status===204){sources.push({source,state:"empty",days:0});continue;}
   const body=await r.text();
   if(body.length>5_000_000){sources.push({source,state:"response_too_large"});continue;}
   const payload=JSON.parse(body);
   if(!payload||typeof payload!=="object"){sources.push({source,state:"unexpected_response"});continue;}
   const daily=splitDaily(payload,start,end,source);
   await save(source,payload,daily);
   sources.push({source,state:"stored",days:daily.length});
  }catch{sources.push({source,state:"request_or_store_failed"});}
 }
 const stored=sources.filter(x=>x.state==="stored").length;
 const result={status:stored===endpoints.length?"complete":stored?"partial":"failed",sources};
 if(afterRecovery){
  try{result.activity_audit=sources.some(s=>[401,429].includes(s.httpStatus))?{status:"skipped_auth_or_rate_limit"}:await afterRecovery(auth.token);}
  catch{result.activity_audit={status:"failed"};}
 }
 return result;
}

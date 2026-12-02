import {normalizeFitStreams} from "./fitStreams.js";
import {GARMIN_BASE} from "../garmin-connection-check/garminCore.js";
const MAX_ZIP=8*1024*1024,MAX_FIT=12*1024*1024;
const finite=(v,min=0,max=Infinity)=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max?v:null;
export function normalizeFitLaps(laps){
 if(!Array.isArray(laps)||laps.length>1000)throw Error("invalid_laps");
 return laps.map((l,i)=>({lap_index:i+1,start_time:l.startTime instanceof Date&&Number.isFinite(l.startTime.getTime())?l.startTime.toISOString():null,
 timer_seconds:finite(l.totalTimerTime),elapsed_seconds:finite(l.totalElapsedTime),distance_meters:finite(l.totalDistance),
 avg_hr:finite(l.avgHeartRate,35,230),max_hr:finite(l.maxHeartRate,35,230),
 avg_speed_mps:finite(l.enhancedAvgSpeed??l.avgSpeed)}));
}
async function boundedBody(response,limit){
 const claimed=Number(response.headers.get("content-length"));
 if(claimed>limit)throw Error("too_large");
 const reader=response.body?.getReader();if(!reader)throw Error("invalid_fit");
 let total=0;const chunks=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>limit){await reader.cancel();throw Error("too_large");}chunks.push(value);}}
 finally{reader.releaseLock();}
 const out=new Uint8Array(total);let offset=0;for(const c of chunks){out.set(c,offset);offset+=c.length;}return out;
}
export async function fetchFitAudit(token,id,decode,fetcher=fetch){
 if(!/^\d{1,24}$/.test(id))throw Error("invalid_id");
 let response;
 try{response=await fetcher(GARMIN_BASE+"/download-service/files/activity/"+id,{headers:{Authorization:"Bearer "+token,Accept:"*/*"},redirect:"error",signal:AbortSignal.timeout(15000)});}
 catch{return {status:"network_error",laps:[]};}
 if(!response.ok)return {status:"unavailable",laps:[],httpStatus:response.status};
 try{
  const bytes=await boundedBody(response,MAX_ZIP);
  const decoded=await decode(bytes,MAX_FIT);
  const laps=normalizeFitLaps(Array.isArray(decoded)?decoded:decoded.laps);
  let stream;
  try{stream=Array.isArray(decoded)?null:normalizeFitStreams(decoded.records,decoded.events);}
  catch(e){stream={status:e?.message==="too_large"?"too_large":"invalid_fit",points:[],timer_events:[],coverage:{}};}
  return {status:laps.length?"complete":"no_laps",laps,...(stream?{stream}:{})};
 }catch(e){return {status:e?.message==="too_large"?"too_large":"invalid_fit",laps:[]};}
}

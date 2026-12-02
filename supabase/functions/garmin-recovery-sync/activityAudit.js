import {GARMIN_BASE} from "../garmin-connection-check/garminCore.js";
const finite=(v,min=0,max=Infinity)=>v!==null&&v!==undefined&&v!==""&&typeof v!=="boolean"&&Number.isFinite(Number(v))&&Number(v)>=min&&Number(v)<=max?Number(v):null;
const limitedText=v=>typeof v==="string"?v.slice(0,200):null;
export function activitySummary(a,start,end){
 const id=String(a?.activityId??"");
 const local=typeof a?.startTimeLocal==="string"?a.startTimeLocal.replace("T"," "):"";
 if(!/^\d{1,24}$/.test(id)||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(local)||local.slice(0,10)<start||local.slice(0,10)>end)return null;
 const stamp=Date.parse(local.replace(" ","T")+"Z");
 if(!Number.isFinite(stamp)||new Date(stamp).toISOString().slice(0,19)!==local.slice(0,19).replace(" ","T"))return null;
 return {activity_id:id,start_local:local,activity_type:limitedText(a.activityType?.typeKey),activity_name:limitedText(a.activityName),
 duration_seconds:finite(a.duration),moving_seconds:finite(a.movingDuration),elapsed_seconds:finite(a.elapsedDuration),
 distance_meters:finite(a.distance),avg_hr:finite(a.averageHR,35,230),max_hr:finite(a.maxHR,35,230),avg_speed_mps:finite(a.averageSpeed)};
}
export async function collectActivitySummaries(token,start,end,save,fetcher=fetch){
 const rows=new Map();let invalid=0,complete=false,pages=0;
 for(let offset=0;offset<300;offset+=100){
  const q=new URLSearchParams({start:String(offset),limit:"100",startDate:start,endDate:end});
  try{
   const r=await fetcher(GARMIN_BASE+"/activitylist-service/activities/search/activities?"+q,{headers:{Authorization:"Bearer "+token,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(10000)});
   if(!r.ok)return {status:"unavailable",httpStatus:r.status,rows:0};
   const body=await r.text();if(body.length>5_000_000)return {status:"response_too_large",rows:0};
   const json=JSON.parse(body),items=Array.isArray(json)?json:Array.isArray(json?.data)?json.data:null;
   if(!items||items.length>100)return {status:"invalid_response",rows:0};
   pages++;
   for(const a of items){const row=activitySummary(a,start,end);if(!row){invalid++;continue;}rows.set(row.activity_id,row);}
   if(items.length<100){complete=true;break;}
  }catch{return {status:"network_or_parse_error",rows:0};}
 }
 try{if(rows.size)await save([...rows.values()]);}catch{return {status:"store_failed",rows:0};}
 return {status:complete&&invalid===0?"complete":"partial",rows:rows.size,invalid,pages};
}

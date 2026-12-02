// Only documented numeric fields, no coordinates or raw data. Preserve source-specific offsets.
const n=(v,min=0,max=Infinity)=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max?v:null;
export function normalizeStreams(payload){
 const rows=Array.isArray(payload)?payload:Object.entries(payload||{}).map(([type,value])=>({type,data:value?.data}));
 const fields={time:"t",heartrate:"hr",distance:"distance_m",velocity_smooth:"speed_mps",watts:"power_w",cadence:"cadence_source",altitude:"altitude_m",temp:"temperature_c"};
 const series=new Map();
 for(const row of rows){if(!Object.hasOwn(fields,row?.type)||!Array.isArray(row.data))continue;if(row.data.length>50000)throw Error("too_large");if(series.has(row.type))throw Error("duplicate_stream");series.set(row.type,row.data);}
 const time=series.get("time");if(!time?.length)return {points:[],coverage:{},status:"no_time"};
 const coverage={},points=[];
 const bounds={hr:[30,240],distance_m:[0,2000000],speed_mps:[0,100],power_w:[0,4000],cadence_source:[0,400],altitude_m:[-500,10000],temperature_c:[-60,100]};
 let last=-1;
 for(let i=0;i<time.length;i++){
  const t=n(time[i],0,200000);if(t===null||t<=last)throw Error("invalid_time");last=t;
  const point={t};
  for(const [type,field] of Object.entries(fields)){
   if(type==="time")continue;
   const values=series.get(type);if(!values||values.length!==time.length)continue;
   const v=n(values[i],...bounds[field]);if(v!==null){point[field]=v;coverage[field]=(coverage[field]||0)+1;}
  }
  points.push(point);
 }
 return {points,coverage,status:Object.keys(coverage).length?"complete":"no_metrics"};
}
export function normalizeIntervals(detail){
 if(!detail||typeof detail!=="object"||Array.isArray(detail))throw Error("invalid_detail");
 const fields=["icu_intervals","intervals","manual_laps","device_laps","garmin_laps","activity_laps","recording_laps","laps","lap_data","work_intervals","splits","auto_splits"];
 const intervals=[];
 for(const series of fields){
  const values=detail[series];if(!Array.isArray(values))continue;
  if(intervals.length+values.length>2000)throw Error("too_many_intervals");
  for(const [i,r] of values.entries()){
   if(!r||typeof r!=="object")continue;
   const x={series,index:i+1,source_type:typeof r.type==="string"?r.type.slice(0,40):null,
    start_index:n(r.start_index),end_index:n(r.end_index),start_offset_s:n(r.start_time??r.start_offset_seconds),end_offset_s:n(r.end_time),
    moving_s:n(r.moving_time),elapsed_s:n(r.elapsed_time),duration_s:n(r.duration??r.seconds??r.secs),
    distance_m:n(r.distance??r.total_distance),avg_hr:n(r.average_heartrate??r.avg_hr,30,240),max_hr:n(r.max_heartrate??r.max_hr,30,240),
    avg_speed_mps:n(r.average_speed,0,100),avg_power_w:n(r.average_watts??r.weighted_average_watts,0,4000),load:n(r.training_load),
    manual_evidence:r.manual===true||r.is_manual===true||r.device_lap===true};
   if([x.moving_s,x.elapsed_s,x.duration_s,x.distance_m].some(v=>v!==null))intervals.push(x);
  }
 }
 return intervals;
}

import {recoveryEvidence,measuredLoad,loadWindows,monthlyProgress,cyclingEvidence,cyclingPowerHistory,recoveryTrainingReview} from "./recoveryLoadEvidence.js";
import {zoneRows,zoneForSport,thresholdSettingHistory} from "./zoneProfile.js";
import {recognizeSourceWorkout} from "./sourceClassification.js";
import {amsterdamDay,shiftDay,num,mean,between,dailySeries,summary,volumeBins,lastMeasurement,exactCrossSourceDuplicates,classifyV2Workout,v2SourceQuality,fitCoverageSummary} from "./v2Helpers.js";
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt=(v,d=0)=>num(v)===null?"—":Number(v).toLocaleString("nl-NL",{minimumFractionDigits:d,maximumFractionDigits:d});
const duration=v=>num(v)===null?"—":Math.floor(Math.round(v)/60)+"u "+String(Math.round(v)%60).padStart(2,"0")+"m";
const date=d=>d?d.slice(8,10)+"-"+d.slice(5,7)+"-"+d.slice(0,4):"—";
const short=d=>d.slice(8,10)+"/"+d.slice(5,7);
const metrics=[["hrv_ms","Nachtelijke HRV","ms","#a8e97c"],["sleep_minutes","Slaapduur","min","#87b9ff"],["sleep_score","Slaapscore","/100","#b8a2ff"],["resting_hr_bpm","Rusthartslag","bpm","#ffad86"],["body_battery_max","Body Battery · maximum","/100","#74dbcf"],["body_battery_latest","Body Battery · laatst gemeten","/100","#7ce1c4"],["stress_avg","Gemiddelde stress","/100","#f6c970"],["hrv_weekly_ms","HRV 7-daags","ms","#a8e97c"],];
const labels={running:"Hardlopen",hyrox:"HYROX",strength:"Kracht",cycling:"Fietsen"};
const card=(title,value,detail="")=>'<article class="v2-kpi"><span>'+esc(title)+'</span><strong>'+esc(value)+'</strong><small>'+esc(detail)+'</small></article>';
const grid=x=>'<div class="v2-kpi-grid">'+x+'</div>';
const val=(k,v,u)=>num(v)===null?"—":k==="sleep_minutes"?duration(v):fmt(v)+" "+u;
const opt=(values,selected)=>values.map(([k,t])=>'<option value="'+esc(k)+'"'+(String(k)===String(selected)?" selected":"")+'>'+esc(t)+'</option>').join("");
const panel=(title,body)=>'<article class="panel"><h2>'+esc(title)+'</h2>'+body+'</article>';
function chart(rows,key,start,end,color,unit){
 const points=dailySeries(rows,key,start,end),valid=points.filter(p=>p.value!==null);if(!valid.length)return '<p class="v2-empty">Geen metingen voor deze periode.</p>';
 let min=Math.min(...valid.map(p=>p.value)),max=Math.max(...valid.map(p=>p.value));const pad=Math.max((max-min)*.12,1);min-=pad;max+=pad;
 const x=i=>48+536*i/Math.max(1,points.length-1),y=v=>145-(v-min)/(max-min)*129;
 let paths=[],cur=[];points.forEach((p,i)=>{if(p.value===null){if(cur.length)paths.push(cur);cur=[];}else cur.push([x(i),y(p.value),p]);});if(cur.length)paths.push(cur);
 const lines=[0,.5,1].map(t=>'<line x1="48" x2="584" y1="'+(16+129*t)+'" y2="'+(16+129*t)+'" stroke="currentColor" opacity=".14"/><text x="40" y="'+(20+129*t)+'" text-anchor="end">'+fmt(max-(max-min)*t)+'</text>').join("");
 const segments=paths.map(p=>'<polyline points="'+p.map(([a,b])=>a+","+b).join(" ")+'" fill="none" stroke="'+color+'" stroke-width="2.5"/>').join("");
 const dots=paths.flat().map(([a,b,p])=>'<circle cx="'+a+'" cy="'+b+'" r="3" fill="'+color+'" tabindex="0" aria-label="'+esc(date(p.date)+" "+fmt(p.value)+" "+unit)+'"><title>'+esc(date(p.date)+" · "+fmt(p.value)+" "+unit)+'</title></circle>').join("");
 return '<svg class="v2-chart" viewBox="0 0 600 174" role="img" aria-label="Meetwaarden per dag">'+lines+segments+dots+'<text x="48" y="165">'+short(start)+'</text><text x="584" y="165" text-anchor="end">'+short(end)+'</text></svg><p class="v2-subtle">'+valid.length+' / '+points.length+' dagen met een meting. Ontbrekende metingen zijn niet ingevuld.</p>';
}
function table(rows,fields,empty="Geen gegevens beschikbaar."){
 if(!rows.length)return '<p class="v2-empty">'+esc(empty)+'</p>';
 return '<div class="v2-table-wrap"><table class="v2-table"><thead><tr>'+fields.map(([n])=>'<th scope="col">'+esc(n)+'</th>').join("")+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+fields.map(([,get])=>'<td>'+esc(get(r))+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>';
}
export function createV2({getUser,go,analysis,openWorkout}){
 let fitCoverage=[],sourceStatus=[],validationRows=[],streamChecks=[],providerStatus=[],providerComparison=[],sampleComparison=[],detailCoverage=[],thresholdObservations=[],unresolvedEvidence=[],personalThresholds=[],webhookAudit=null,zoneHistory=[],zoneSnapshot=null,qualityState="idle",qualityFilter="all",owner=null,token=0,garmin=[],workouts=[],combined=[],combinedState="idle",fitnessRows=[],fitnessState="idle",duplicatePairs=[],gs="idle",ws="idle",period=30,metric="hrv_ms",sportPeriod=28,selected="";
 const el=id=>document.getElementById(id);
 let syncState="",syncGeneration=0,syncBusy=false,lastAttempt=0;
 const syncLabels={queued:"Garmin synchroniseren…",running:"Garmin synchroniseren…",complete:"Garmin-synchronisatie geslaagd.",partial:"Garmin deels bijgewerkt.",failed:"Garmin-update mislukt. Bestaande gegevens blijven beschikbaar.",not_connected:"",not_started:"",unavailable:"Garmin-update niet beschikbaar.",pending:"Garmin-update loopt mogelijk nog."};
 async function syncOnOpen(){
  if(!owner||syncBusy||document.visibilityState==="hidden"||Date.now()-lastAttempt<15*60*1000)return;
  const who=owner,id=++syncGeneration;syncBusy=true;lastAttempt=Date.now();
  const safe=()=>owner===who&&getUser()?.id===who&&id===syncGeneration;
  try{
   const {getSupabaseClient}=await import("../lib/supabase.js");const c=getSupabaseClient();if(!c||!safe())return;
   const call=async(start)=>{const r=await c.rpc("garmin_app_sync",{p_start:start});if(r.error)throw r.error;return r.data;};
   let status=await call(true);if(!safe())return;syncState=status;recovery();
   for(let i=0;i<30&&["queued","running"].includes(status);i++){
    await new Promise(resolve=>setTimeout(resolve,5000));if(!safe())return;
    status=await call(false);if(!safe())return;syncState=status;recovery();
   }
   if(["queued","running"].includes(status)){syncState="pending";recovery();}
   else if(["complete","partial"].includes(status))refresh();
  }catch{if(safe()){syncState="unavailable";recovery();}}
  finally{if(id===syncGeneration)syncBusy=false;}
 }
 const syncNote=()=>syncLabels[syncState]?'<p class="v2-subtle" role="status">'+esc(syncLabels[syncState])+'</p>':"";
 function refresh(){
  if(!owner)return;const who=owner,id=++token;gs=ws="loading";garmin=[];workouts=[];combined=[];combinedState="loading";fitnessRows=[];fitnessState="loading";fitCoverage=[];sourceStatus=[];validationRows=[];streamChecks=[];providerStatus=[];providerComparison=[];sampleComparison=[];detailCoverage=[];thresholdObservations=[];unresolvedEvidence=[];personalThresholds=[];webhookAudit=null;zoneHistory=[];zoneSnapshot=null;qualityState="loading";duplicatePairs=[];paint();
  (async()=>{
   try{
    const {getSupabaseClient}=await import("../lib/supabase.js");const c=getSupabaseClient();if(!c)throw Error("Geen cloud");
    const {data,error}=await c.auth.getUser();if(error||data.user?.id!==who)throw Error("Geen sessie");
    const safe=()=>id===token&&owner===who&&getUser()?.id===who;
    await Promise.all([(async()=>{try{const r=await c.from("intervals_icu_fitness_daily").select("date,ctl,atl,form,ctl_load,atl_load").eq("user_id",who).gte("date",shiftDay(amsterdamDay(),-364)).lte("date",amsterdamDay()).order("date",{ascending:true}).limit(1000);if(r.error)throw r.error;if(!safe())return;fitnessRows=r.data||[];fitnessState="ready";}catch{if(safe())fitnessState="error";}if(safe())paint();})(),(async()=>{try{const [f,s,v,z,sc,zh,ps,pc,wh,mc,dc,th,ue,pt]=await Promise.all([c.from("trainingiq_fit_coverage").select("activity_id,start_local,activity_name,activity_type,match_status,candidate_count,fit_status,lap_count,stream_status,point_count,coverage,stream_fetched_at,summary_fetched_at").eq("user_id",who).order("start_local",{ascending:false}).limit(1000),c.from("trainingiq_source_sync_status").select("source,status,last_sync,record_count,last_webhook,successful_webhooks").eq("user_id",who),c.from("trainingiq_activity_validation").select("activity_id,start_local,activity_name,match_status,stored_source,stored_duration_seconds,garmin_duration_seconds,moving_seconds,elapsed_seconds,stored_distance_m,garmin_distance_m,stored_avg_hr,garmin_avg_hr,stored_pace_sec_km,garmin_pace_sec_km,timer_pace_seconds_per_km,moving_pace_seconds_per_km,elapsed_pace_seconds_per_km,fit_lap_count,stored_lap_count,unique_lap_matches,duration_agrees,distance_agrees,hr_agrees,laps_needing_review").eq("user_id",who).order("start_local",{ascending:false}).limit(1000),c.from("garmin_hr_zone_snapshot").select("status,zones,fetched_at").eq("user_id",who).maybeSingle(),c.from("trainingiq_fit_stream_validation").select("activity_id,start_local,activity_name,sample_count,hr_samples,first_offset_s,last_offset_s,out_of_order,duplicate_offsets,longest_gap_s,unweighted_hr,sample_max_hr,max_recorded_distance_m,garmin_summary_avg_hr,garmin_summary_max_hr,garmin_summary_distance_m,garmin_elapsed_s,max_hr_difference_bpm,max_distance_difference_m,unweighted_hr_difference_bpm").eq("user_id",who).order("start_local",{ascending:false}).limit(1000),c.from("garmin_hr_zone_history").select("observed_on,fetched_at,zones").eq("user_id",who).order("observed_on",{ascending:false}).limit(365),c.from("trainingiq_provider_refresh_status").select("provider,status,checked_at,last_success_at,records").eq("user_id",who),c.from("trainingiq_provider_comparison").select("provider,activity_id,activity_date,title,sport,match_status,candidates,canonical_workout_id,duration_seconds,distance_m,avg_hr,load,fetched_at,combined_sport,combined_duration_seconds,garmin_moving_seconds,garmin_elapsed_seconds,combined_distance_m,combined_avg_hr,stored_intervals_load,duration_gap_s,distance_gap_m,hr_gap_bpm").eq("user_id",who).order("activity_date",{ascending:false}).limit(500),c.from("trainingiq_strava_webhook_audit").select("status,subscription_count,checked_at").eq("user_id",who).maybeSingle(),c.from("trainingiq_sample_comparison").select("provider,activity_id,garmin_activity_id,source_fetched_at,garmin_fetched_at,compared_at,metrics").eq("user_id",who).order("compared_at",{ascending:false}).limit(1000),c.from("trainingiq_detail_coverage").select("provider,activity_id,detail_status,point_count,interval_count,fetched_at").eq("user_id",who).limit(1000),c.from("trainingiq_intervals_threshold_observations").select("date,sport,lthr_bpm,threshold_pace_sec_km").eq("user_id",who).order("date",{ascending:false}).limit(1000),c.from("trainingiq_unresolved_activity_evidence").select("start_local,source,sport,title,duration_min,garmin_timer_min,garmin_moving_min,garmin_elapsed_min,distance_km,garmin_distance_km,avg_hr,garmin_avg_hr,intervals_garmin_id_matches,strava_garmin_id_matches").eq("user_id",who).order("start_local",{ascending:false}).limit(500),c.from("trainingiq_personal_thresholds").select("sport,lthr_bpm,source,measured_on,threshold_pace_sec_km").eq("user_id",who)]);if(f.error||s.error||v.error||z.error||sc.error||zh.error)throw Error("quality unavailable");if(!safe())return;fitCoverage=f.data||[];sourceStatus=s.data||[];validationRows=v.data||[];zoneSnapshot=z.data||null;streamChecks=sc.data||[];zoneHistory=zh.data||[];providerStatus=ps.error?[]:ps.data||[];providerComparison=pc.error?[]:pc.data||[];webhookAudit=wh.error?null:wh.data||null;sampleComparison=mc.error?[]:mc.data||[];detailCoverage=dc.error?[]:dc.data||[];thresholdObservations=th.error?[]:th.data||[];unresolvedEvidence=ue.error?[]:ue.data||[];personalThresholds=pt.error?[]:pt.data||[];qualityState="ready";}catch{if(safe())qualityState="error";}if(safe())paint();})(),(async()=>{try{const rows=[];for(let offset=0;;offset+=250){const r=await c.from("trainingiq_combined_workouts").select("id,date,title,sport,sources,match_status,duration_min,distance_km,avg_hr,workout_type,duration_source,distance_source,avg_hr_source,title_source,intervals_load,garmin_fit_status,garmin_lap_count,stored_lap_count").eq("user_id",who).order("date",{ascending:false}).order("id").range(offset,offset+249);if(r.error)throw r.error;if(!safe())return;rows.push(...(r.data||[]));if((r.data||[]).length<250)break;}combined=rows;combinedState="ready";}catch{if(safe())combinedState="error";}if(safe())paint();})(),(async()=>{try{const r=await c.from("garmin_recovery_overview").select("calendar_date,last_synced_at,hrv_ms,hrv_weekly_ms,hrv_status,sleep_minutes,sleep_score,deep_sleep_minutes,rem_sleep_minutes,resting_hr_bpm,body_battery_max,body_battery_latest,body_battery_charged,body_battery_drained,stress_avg,garmin_vo2max_generic,garmin_vo2max_cycling").eq("user_id",who).order("calendar_date",{ascending:false}).limit(100);if(r.error)throw r.error;if(!safe())return;garmin=r.data||[];gs="ready";if(!garmin.some(x=>x.calendar_date===selected))selected=garmin[0]?.calendar_date||"";}catch{if(safe())gs="error";}if(safe())paint();})(),(async()=>{try{const result=[];for(let offset=0;;offset+=250){const r=await c.from("workouts").select("id,date,start_time,title,sport,source,workout_type,duration_min,distance_km,avg_hr,strava_avg_watts:raw_payload->strava_activity->average_watts,strava_device_watts:raw_payload->strava_activity->device_watts,strava_trainer:raw_payload->strava_activity->trainer,strava_sport_type:raw_payload->strava_activity->sport_type,workout_segments(name,segment_type,sets,reps,weight_kg)").eq("user_id",who).gte("date",shiftDay(amsterdamDay(),-89)).order("date",{ascending:false}).order("id").range(offset,offset+249);if(r.error)throw r.error;if(!safe())return;result.push(...(r.data||[]));if((r.data||[]).length<250)break;}const deduped=exactCrossSourceDuplicates(result);workouts=deduped.rows;duplicatePairs=deduped.pairs;ws="ready";}catch{if(safe())ws="error";}if(safe())paint();})()]);
   }catch{if(id===token&&owner===who){gs=ws="error";combinedState="error";fitnessState="error";qualityState="error";paint();}}
  })();
 }
 function resetForUser(uid){if(owner===uid)return;owner=uid;token++;syncGeneration++;syncBusy=false;lastAttempt=0;syncState="";garmin=[];workouts=[];combined=[];combinedState="loading";fitnessRows=[];fitnessState="loading";fitCoverage=[];sourceStatus=[];validationRows=[];streamChecks=[];providerStatus=[];providerComparison=[];sampleComparison=[];detailCoverage=[];thresholdObservations=[];unresolvedEvidence=[];personalThresholds=[];webhookAudit=null;zoneHistory=[];zoneSnapshot=null;qualityState="loading";duplicatePairs=[];selected="";gs=ws="idle";paint();if(uid){refresh();syncOnOpen();}}
 const msg=s=>s==="loading"?"Gegevens ophalen…":s==="error"?"Gegevens niet beschikbaar. Probeer opnieuw.":s==="ready"?"Geen gegevens in deze periode.":"Log in om je gegevens te bekijken.";
 
function intervalsFitnessSeries(rows,today,days=365){
 const byDate=new Map(rows.map(row=>[String(row.date||"").slice(0,10),row]));
 const visibleStart=shiftDay(today,-(days-1)),points=[];
 for(let day=visibleStart;day<=today;day=shiftDay(day,1)){
  const row=byDate.get(day);
  const fitness=num(row?.ctl),fatigue=num(row?.atl);
  const form=num(row?.form)??(fitness!==null&&fatigue!==null?fitness-fatigue:null);
  const load=num(row?.ctl_load)??num(row?.atl_load);
  points.push({date:day,load,fitness,fatigue,form});
 }
 return points.some(point=>point.fitness!==null||point.fatigue!==null)?points:[];
}
function renderIntervalsFitness(rows,today){
 const points=intervalsFitnessSeries(rows,today,365);
 if(!points.length)return '<p class="v2-empty">Nog geen conditiedata uit Intervals.icu beschikbaar.</p>';
 const firstMeasured=points.findIndex(p=>p.fitness!==null||p.fatigue!==null);
 if(firstMeasured>0)points.splice(0,firstMeasured);
 const width=1100,height=360,left=52,right=32,top=22,topBottom=216,formTop=244,formBottom=322,n=points.length;
 const measuredValues=points.flatMap(p=>[p.fitness,p.fatigue]).filter(v=>v!==null),formValues=points.map(p=>p.form).filter(v=>v!==null);
 const maxValue=Math.max(10,...measuredValues);
 const maxLoad=Math.max(20,Math.ceil(maxValue/10)*10);
 const minForm=Math.min(-35,...formValues.map(v=>Math.floor(v/5)*5));
 const maxForm=Math.max(15,...formValues.map(v=>Math.ceil(v/5)*5));
 const x=i=>left+i/Math.max(1,n-1)*(width-left-right);
 const yLoad=v=>topBottom-v/maxLoad*(topBottom-top);
 const yForm=v=>formBottom-(v-minForm)/(maxForm-minForm)*(formBottom-formTop);
 const path=field=>{let d="",active=false;points.forEach((p,i)=>{if(p[field]===null){active=false;return;}d+=(active?" L":" M")+x(i).toFixed(1)+","+yLoad(p[field]).toFixed(1);active=true;});return d;};
 const areas=[];let segment=[];points.forEach((p,i)=>{if(p.fitness===null){if(segment.length)areas.push(segment);segment=[];}else segment.push([x(i),yLoad(p.fitness)]);});if(segment.length)areas.push(segment);
 const area=areas.map(s=>"M"+s[0][0].toFixed(1)+","+topBottom+" "+s.map(([a,b])=>"L"+a.toFixed(1)+","+b.toFixed(1)).join(" ")+" L"+s[s.length-1][0].toFixed(1)+","+topBottom+" Z").join(" ");
 const loadTicks=Array.from({length:5},(_,i)=>Math.round(maxLoad*i/4));
 const loadGrid=loadTicks.map(v=>'<line class="v2-icu-grid" x1="'+left+'" y1="'+yLoad(v).toFixed(1)+'" x2="'+(width-right)+'" y2="'+yLoad(v).toFixed(1)+'"/><text class="v2-icu-axis-label" x="'+(left-9)+'" y="'+(yLoad(v)+4).toFixed(1)+'" text-anchor="end">'+v+'</text>').join("");
 const bands=[[Math.max(5,minForm),maxForm,"#132337"],[Math.max(-10,minForm),Math.min(5,maxForm),"#171d27"],[Math.max(-30,minForm),Math.min(-10,maxForm),"#10251d"],[minForm,Math.min(-30,maxForm),"#28191d"]].filter(b=>b[1]>b[0]).map(b=>'<rect class="v2-icu-zone" x="'+left+'" y="'+yForm(b[1]).toFixed(1)+'" width="'+(width-left-right)+'" height="'+(yForm(b[0])-yForm(b[1])).toFixed(1)+'" fill="'+b[2]+'"/>').join("");
 const formTicks=formValues.length?[maxForm,5,-10,-30,minForm].filter((v,i,a)=>v>=minForm&&v<=maxForm&&a.indexOf(v)===i):[];
 const formGrid=formTicks.map(v=>'<line class="v2-icu-grid" x1="'+left+'" y1="'+yForm(v).toFixed(1)+'" x2="'+(width-right)+'" y2="'+yForm(v).toFixed(1)+'"/><text class="v2-icu-axis-label" x="'+(left-9)+'" y="'+(yForm(v)+4).toFixed(1)+'" text-anchor="end">'+v+'</text>').join("");
 const start=points[0].date,end=points[n-1].date,monthTicks=[];
 let cursor=Date.UTC(Number(start.slice(0,4)),Number(start.slice(5,7))-1,1);
 while(cursor<=Date.parse(end+"T12:00:00Z")){
  const day=new Date(cursor).toISOString().slice(0,10);
  if(day>=start){const index=Math.max(0,Math.round((Date.parse(day+"T12:00:00Z")-Date.parse(start+"T12:00:00Z"))/86400000));monthTicks.push({index,label:new Date(cursor).toLocaleDateString("nl-NL",{month:"short",timeZone:"Europe/Amsterdam"})});}
  const dt=new Date(cursor);dt.setUTCMonth(dt.getUTCMonth()+1);cursor=Date.UTC(dt.getUTCFullYear(),dt.getUTCMonth(),1);
 }
 const xTicks=monthTicks.map(t=>'<line class="v2-icu-grid v2-icu-grid-vertical" x1="'+x(t.index).toFixed(1)+'" y1="'+top+'" x2="'+x(t.index).toFixed(1)+'" y2="'+formBottom+'"/><text class="v2-icu-axis-label" x="'+x(t.index).toFixed(1)+'" y="'+(formBottom+20)+'" text-anchor="middle">'+esc(t.label)+'</text>').join("");
 const zoneColor=v=>v>5?"#38a7ef":v<-30?"#ef4444":v<-10?"#22c55e":"#9ca3af";
 const formLines=points.slice(1).map((p,i)=>{const a=points[i];if(a.form===null||p.form===null)return "";return `<path d="M${x(i).toFixed(1)},${yForm(a.form).toFixed(1)} L${x(i+1).toFixed(1)},${yForm(p.form).toFixed(1)}" fill="none" stroke="${zoneColor((a.form+p.form)/2)}" stroke-width="2.2" stroke-linecap="round"/>`;}).join("");
 const latestIndex=points.reduce((last,p,i)=>p.fitness!==null||p.fatigue!==null?i:last,-1);
 const latest=points[latestIndex],latestX=x(latestIndex);
 const dateLabel=icuHoverDate(latest.date);
 const summary='<div class="v2-icu-summary"><div class="v2-icu-date"><span>Datum</span><strong data-icu-selected-date>'+esc(dateLabel)+'</strong></div>'+[["fitness","Conditie",latest.fitness],["fatigue","Verm.",latest.fatigue],["form","Vorm",latest.form]].map(([kind,label,value])=>'<div class="'+kind+'"><span>'+label+'</span><strong data-icu-value="'+kind+'">'+fmt(value,0)+'</strong></div>').join("")+'</div>';
 const loadMarks=points.map((p,i)=>p.load===null||p.load<=0?"":'<circle class="v2-icu-load-mark" cx="'+x(i).toFixed(1)+'" cy="'+(topBottom-3)+'" r="2.4"><title>Dagload '+fmt(p.load,0)+'</title></circle>').join("");
 const latestFitness=latest.fitness===null?"":'<circle cx="'+latestX.toFixed(1)+'" cy="'+yLoad(latest.fitness).toFixed(1)+'" r="4" fill="#38bdf8"><title>Conditie '+fmt(latest.fitness,0)+'</title></circle>';
 const latestFatigue=latest.fatigue===null?"":'<circle cx="'+latestX.toFixed(1)+'" cy="'+yLoad(latest.fatigue).toFixed(1)+'" r="4" fill="#a855f7"><title>Vermoeidheid '+fmt(latest.fatigue,0)+'</title></circle>';
 const pointData=esc(JSON.stringify(points.map(p=>[p.date,p.fitness,p.fatigue,p.form])));
 const hoverX=latestX.toFixed(1);
 const hoverFitnessY=latest.fitness===null?topBottom:yLoad(latest.fitness),hoverFatigueY=latest.fatigue===null?topBottom:yLoad(latest.fatigue),hoverFormY=latest.form===null?formBottom:yForm(latest.form);
 const hoverOverlay='<line class="v2-icu-crosshair" data-icu-crosshair x1="'+hoverX+'" y1="'+top+'" x2="'+hoverX+'" y2="'+formBottom+'"/><circle class="v2-icu-hover-dot fitness" data-icu-dot="fitness" cx="'+hoverX+'" cy="'+hoverFitnessY.toFixed(1)+'" r="4.2"'+(latest.fitness===null?' visibility="hidden"':'')+'/><circle class="v2-icu-hover-dot fatigue" data-icu-dot="fatigue" cx="'+hoverX+'" cy="'+hoverFatigueY.toFixed(1)+'" r="4.2"'+(latest.fatigue===null?' visibility="hidden"':'')+'/><circle class="v2-icu-hover-dot form" data-icu-dot="form" cx="'+hoverX+'" cy="'+hoverFormY.toFixed(1)+'" r="4.2"'+(latest.form===null?' visibility="hidden"':'')+'/>';
 const svg='<div class="v2-icu-chart-wrap"><svg class="v2-icu-chart" viewBox="0 0 '+width+" "+height+'" role="img" tabindex="0" aria-label="Intervals.icu conditie, vermoeidheid en vorm over 365 dagen. Beweeg over de grafiek of gebruik de pijltjestoetsen voor dagwaarden." data-chart-points="'+pointData+'" data-chart-max-load="'+maxLoad+'" data-chart-form-min="'+minForm+'" data-chart-form-max="'+maxForm+'" data-selected-index="'+latestIndex+'">'+bands+loadGrid+formGrid+xTicks+'<path d="'+area+'" fill="#38bdf8" fill-opacity=".12"/><path d="'+path("fitness")+'" class="v2-icu-fitness-line"/><path d="'+path("fatigue")+'" class="v2-icu-fatigue-line"/>'+loadMarks+formLines+latestFitness+latestFatigue+hoverOverlay+'<text class="v2-icu-vertical-label" transform="translate(15 '+((top+topBottom)/2)+') rotate(-90)" text-anchor="middle">Trainingsbelasting per dag</text><text class="v2-icu-vertical-label" transform="translate(15 '+((formTop+formBottom)/2)+') rotate(-90)" text-anchor="middle">Vorm</text></svg><div class="v2-icu-legend"><span><i class="load"></i>Dagload</span><span><i class="fitness"></i>Conditie · Intervals.icu</span><span><i class="fatigue"></i>Vermoeidheid · Intervals.icu</span><span><i class="form"></i>Vorm · Intervals.icu</span></div><p class="v2-subtle">Hover of focus op de grafiek voor de dagwaarden. Dagwaarden rechtstreeks uit Intervals.icu.</p></div>';
 return summary+svg;
}

function icuHoverDate(value){
 const d=new Date(value+"T12:00:00");
 return d.toLocaleDateString("nl-NL",{weekday:"short",day:"2-digit",month:"short",timeZone:"Europe/Amsterdam"}).replace(/\./g,"").toLowerCase();
}
function selectIcuChartPoint(svg,index){
 let points=[];
 try{points=JSON.parse(svg.dataset.chartPoints||"[]");}catch{return;}
 if(!points.length)return;
 index=Math.max(0,Math.min(points.length-1,Number(index)||0));
 svg.dataset.selectedIndex=String(index);
 const [day,fitness,fatigue,form]=points[index];
 const header=svg.closest(".panel")?.querySelector(".v2-icu-summary");
 if(header){
  const dateNode=header.querySelector("[data-icu-selected-date]");
  if(dateNode)dateNode.textContent=icuHoverDate(day);
  for(const [key,value] of [["fitness",fitness],["fatigue",fatigue],["form",form]]){
   const node=header.querySelector('[data-icu-value="'+key+'"]');
   if(node)node.textContent=fmt(value,0);
  }
 }
 const left=52,right=32,width=1100,top=22,topBottom=216,formTop=244,formBottom=322;
 const x=left+index/Math.max(1,points.length-1)*(width-left-right);
 const line=svg.querySelector("[data-icu-crosshair]");
 if(line){line.setAttribute("x1",x.toFixed(1));line.setAttribute("x2",x.toFixed(1));}
 const maxLoad=Number(svg.dataset.chartMaxLoad)||70;
 const minForm=Number(svg.dataset.chartFormMin)||-35,maxForm=Number(svg.dataset.chartFormMax)||15;
 const values={fitness,fatigue,form};
 for(const dot of svg.querySelectorAll("[data-icu-dot]")){
  const key=dot.getAttribute("data-icu-dot"),value=values[key];
  if(value===null||value===undefined||!Number.isFinite(Number(value))){dot.setAttribute("visibility","hidden");continue;}
  let y;
  if(key==="form")y=formBottom-(Number(value)-minForm)/(maxForm-minForm)*(formBottom-formTop);
  else y=topBottom-Number(value)/maxLoad*(topBottom-top);
  dot.setAttribute("cx",x.toFixed(1));dot.setAttribute("cy",y.toFixed(1));dot.setAttribute("visibility","visible");
 }
}
function recovery(){
  const target=el("v2RecoveryContent"),dash=el("v2DashboardRecovery");if(!target||!dash)return;const latest=garmin[0],today=amsterdamDay();
  if(!owner||!latest){target.innerHTML=dash.innerHTML='<p class="v2-empty" role="status">'+esc(msg(gs))+'</p>'+syncNote();return;}
  const end=latest.calendar_date,start=shiftDay(end,-period+1),range=between(garmin,start,end),stamp=latest.last_synced_at?new Date(latest.last_synced_at).toLocaleString("nl-NL",{timeZone:"Europe/Amsterdam"}):"onbekend";
  const fresh='<div class="v2-provider-status"><span class="v2-provider-mark" aria-hidden="true">G</span><div><strong>Garmin Connect</strong><small>Laatste meting '+esc(date(end))+' · bijgewerkt '+esc(stamp)+(end<today?' · geen meting voor vandaag':'')+'</small></div>'+syncNote()+'</div>';
  const recoveryCards=grid(metrics.slice(0,4).map(([k,n,u])=>card(n,val(k,latest[k],u),date(end))).join(""));
  const icuGraph=panel("Intervals.icu · conditie en vorm",fitnessState==="ready"?renderIntervalsFitness(fitnessRows,today):fitnessState==="error"?'<p class="v2-empty">Intervals.icu-load kon niet worden opgehaald.</p>':'<p class="v2-subtle">Intervals.icu-load wordt geladen.</p>');
  dash.innerHTML='<div class="v2-dashboard-recovery-grid">'+recoveryCards+icuGraph+'</div>'+fresh;
  const chosen=metrics.find(m=>m[0]===metric)||metrics[0];
  const evidence=recoveryEvidence(garmin,end);
  const baselinePanel=panel("Persoonlijke herstelreferentie",grid(card("HRV mediaan",val("",evidence.baseline,"ms"),evidence.baselineN+"/28 eerdere dagen")+card("HRV spreidingsband",evidence.band?fmt(evidence.band[0])+"–"+fmt(evidence.band[1])+" ms":"—","Robuuste spreiding, geen medische norm")+card("Slaap · 7 dagen",duration(evidence.sleepMean),evidence.sleepN+"/7 gemeten dagen")+card("Rusthartslag mediaan",val("",evidence.restingBaseline,"bpm"),evidence.restingN+"/28 eerdere dagen"))+"<p class=\"v2-subtle\">Minimaal 14 eerdere metingen nodig voor een persoonlijke referentie. De actuele dag telt niet mee in de referentie.</p>");
  const review=recoveryTrainingReview(garmin,combinedState==="ready"?combined:[],today);
  const reviewPanel='<details class="panel v2-disclosure"><summary><strong>Herstel en training · laatste 14 dagen</strong><span>Openen</span></summary><p class="v2-subtle">Gemeten gemiddelden naast geregistreerde sessies.</p>'+table([review.previous,review.recent],[["Periode",r=>date(r.start)+" – "+date(r.end)],["HRV",r=>fmt(r.hrv.mean,1)+" ("+r.hrv.count+"/7)"],["Slaap",r=>duration(r.sleep.mean)+" ("+r.sleep.count+"/7)"],["Rust-HF",r=>fmt(r.resting.mean,1)+" ("+r.resting.count+"/7)"],["Sessies",r=>combinedState==="ready"?r.load.sessions:"—"],["Gemeten load",r=>combinedState==="ready"?fmt(r.load.observed,1)+" ("+r.load.measured+"/"+r.load.sessions+")":"—"]])+'<p class="v2-subtle">Verschil laatste 7 vs vorige 7 alleen wanneer beide periodes 7/7 metingen hebben: HRV '+esc(fmt(review.deltas.hrv,1))+' ms · slaap '+esc(fmt(review.deltas.sleep,1))+' min · rust-HF '+esc(fmt(review.deltas.resting,1))+' bpm.</p>'+table([...review.rows].reverse(),[["Datum",r=>date(r.date)],["HRV",r=>fmt(r.hrv)],["Slaap",r=>duration(r.sleep)],["Rust-HF",r=>fmt(r.resting)],["Sessies",r=>combinedState==="ready"?r.sessions:"—"],["Load",r=>combinedState==="ready"?fmt(r.observed,1)+" ("+r.measured+"/"+r.sessions+")":"—"]])+'</details>';
  const trend='<article class="panel"><div class="panel-header"><h2>'+esc(chosen[1])+'</h2><div class="v2-filters"><label>Periode<select id="v2RecoveryPeriod">'+opt([7,30,90].map(n=>[n,n+" dagen"]),period)+'</select></label><label>Meting<select id="v2Metric">'+opt(metrics.map(([k,n])=>[k,n]),metric)+'</select></label></div></div><p class="v2-subtle">'+date(start)+' t/m '+date(end)+' · gemiddelde beschikbare waarden: '+esc(val(chosen[0],mean(range.map(r=>r[chosen[0]])),chosen[2]))+'</p>'+chart(range,chosen[0],start,end,chosen[3],chosen[2])+'</article>';
  target.innerHTML=fresh+baselinePanel+reviewPanel+grid(metrics.slice(0,6).map(([k,n,u])=>card(n,val(k,latest[k],u),"7-daags gemiddelde: "+val(k,mean(between(garmin,shiftDay(end,-6),end).map(r=>r[k])),u))).join(""))+trend;
 }
 async function exportCombined(button){
  if(!owner||getUser()?.id!==owner||combinedState!=="ready")return;
  const who=owner,id=token,to=amsterdamDay(),from=shiftDay(to,-89);
  const safe=()=>owner===who&&getUser()?.id===who&&token===id;
  button.disabled=true;const original=button.textContent;button.textContent="Export voorbereiden…";
  try{
   const {getSupabaseClient}=await import("../lib/supabase.js");const client=getSupabaseClient();if(!client||!safe())return;
   const rows=between(combined,from,to,"date"),laps=[];
   const ids=new Set(rows.map(r=>r.id));
   for(let offset=0;offset<30000;offset+=500){
    const r=await client.from("trainingiq_combined_laps").select("combined_id,date,source_series,source_record_id,lap_index,start_offset_seconds,duration_seconds,elapsed_seconds,distance_meters,avg_hr,max_hr,avg_speed_mps,label,exercise_type,lap_role,effort_goal,original_pace").eq("user_id",who).gte("date",from).lte("date",to).order("combined_id").order("source_series").order("source_record_id").order("lap_index").range(offset,offset+499);
    if(r.error)throw r.error;if(!safe())return;
    laps.push(...(r.data||[]).filter(l=>ids.has(l.combined_id)));
    if((r.data||[]).length<500)break;
    if(offset===29500)throw Error("Export limit");
   }
   if(!safe())return;
   const payload={schema:"trainingiq-combined-v2",exported_at:new Date().toISOString(),from,to,workouts:rows,laps,recovery:gs==="ready"?between(garmin,from,to):[],notes:["Source-labelled lap series overlap; never sum across them.","Missing values are null. Garmin timer duration and stored workout duration may differ.","Private training and recovery data. Share only intentionally."]};
   const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:"application/json"}));
   const link=document.createElement("a");link.href=url;link.download="trainingiq-combined-"+to+".json";document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch{if(safe())window.alert("Export niet voltooid. Probeer opnieuw; er is geen onvolledig bestand geëxporteerd.");}
  finally{button.disabled=false;button.textContent=original;}
 }
 function sportPage(sport,id){
  const node=el(id);if(!node)return;if(!owner||ws!=="ready"){node.innerHTML='<p class="v2-empty">'+esc(msg(ws))+'</p>';return;}
  const today=amsterdamDay(),weekStart=shiftDay(today,-((new Date(today+"T12:00:00Z").getUTCDay()+6)%7)),start=sportPeriod===7?weekStart:shiftDay(today,-sportPeriod+1),end=sportPeriod===7?shiftDay(weekStart,6):today;
  const rows=between(workouts,start,end,"date").filter(w=>sport==="all"||classifyV2Workout(w).sport===sport),s=summary(rows),bins=volumeBins(rows,start,end),max=Math.max(1,...bins.map(b=>b.minutes??0)),recent=rows.slice(0,15);
  const sports=sport==="all"?grid(Object.keys(labels).map(k=>{const a=summary(rows.filter(w=>classifyV2Workout(w).sport===k));return card(labels[k],duration(a.minutes),a.count+" sessies");}).join("")):"";
  const bar='<div class="v2-bars">'+bins.map(b=>'<div class="v2-bar-row"><span>'+short(b.date)+'</span><div class="v2-bar-track"><div style="width:'+(100*(b.minutes??0)/max)+'%"></div></div><strong>'+esc(b.count===0?"0u":duration(b.minutes))+'</strong><small>'+b.count+' sessies'+(b.count>b.durationCount?' · duur deels onbekend':'')+'</small></div>').join("")+'</div>';
  const sessions=recent.length?table(recent,[["Datum",r=>date(r.date)],["Training",r=>r.title],["Type",r=>classifyV2Workout(r).label],["Duur",r=>duration(r.duration_min)],["Afstand",r=>num(r.distance_km)>0?fmt(r.distance_km,1)+" km":"—"],["Gem. HF",r=>num(r.avg_hr)>0?fmt(r.avg_hr)+" bpm":"—"]],"Geen trainingen in deze periode.")+'<div class="v2-recent-links">'+recent.map(w=>'<button class="ghost-button" data-v2-open="'+esc(w.id)+'">'+esc(date(w.date)+" · "+w.title)+'</button>').join("")+'</div>':'<p class="v2-empty">Geen trainingen in deze periode.</p>';
  const monthly=sport==="all"&&combinedState==="ready"?'<details class="panel v2-disclosure"><summary><strong>Maandoverzicht · afgelopen 3 maanden</strong><span>Openen</span></summary><p class="v2-subtle">De lopende maand telt mee tot vandaag. Duur en load zijn deelwaarden bij onvolledige dekking.</p>'+table(monthlyProgress(combined,today),[["Maand",r=>r.month],["Sport",r=>labels[r.sport]||r.sport],["Sessies",r=>r.sessions],["Duur",r=>duration(r.minutes)]])+'</details>':"";
  const bike=sport==="all"&&combinedState==="ready"?(()=>{const data=cyclingEvidence(combined,today);return '<details class="panel v2-disclosure"><summary><strong>Fietsen</strong><span>'+data.sessions+' sessies · openen</span></summary>'+grid(card("Fietssessies",data.sessions,"90 dagen")+card("Met hartslag",data.withHr)+card("Met bruikbare duur en afstand",data.withDistance))+"<p class=\"v2-subtle\">Snelheid is afstand / geregistreerde duur. Buitenritten, indoor, wind en terrein verschillen; er wordt geen vermogensprogressie afgeleid.</p>"+table(data.rows,[["Datum",r=>date(r.date)],["Training",r=>r.title],["Duur",r=>duration(r.minutes)],["HF",r=>fmt(r.hr)+" bpm"],["Snelheid",r=>fmt(r.speed,1)+" km/u"]])+"</details>";})():"";
  node.innerHTML='<div class="v2-filters"><label>Periode<select data-v2-sport-period>'+opt([7,28,90].map(n=>[n,n+" dagen"]),sportPeriod)+'</select></label><span class="v2-subtle">'+date(start)+' t/m '+date(end)+' · cloudlogboek</span></div>'+grid(card("Trainingen",s.count)+card("Trainingsduur",duration(s.minutes),s.durationCount+" met duur")+(sport==="running"?card("Loopafstand",s.km===null?"—":fmt(s.km,1)+" km",s.distanceCount+" met afstand"):card("Gem. sessiehartslag",val("",mean(rows.map(r=>num(r.avg_hr)>0?r.avg_hr:null)),"bpm"),"Ongewogen gemiddelde"))+card("Laatste sessie",recent[0]?date(recent[0].date):"—"))+sports+panel("Volume per 7 dagen",bar)+'<details class="panel v2-disclosure"><summary><strong>Recente sessies</strong><span>'+recent.length+' sessies · openen</span></summary>'+sessions+'</details>'+monthly+bike;
 }
 function profileZones(){
  const target=el("v2ZoneProfile");if(!target)return;
  if(!owner||qualityState!=="ready"){target.innerHTML='<p class="v2-subtle" role="status">'+esc(msg(owner?qualityState:"idle"))+'</p>';return;}
  const reference=personalThresholds.find(r=>r.sport==="running");
  const personal=panel("Persoonlijke drempel · hardlopen",reference?grid(card("Voorkeursreferentie LT2",fmt(reference.lthr_bpm)+" bpm")+card("Bron",reference.source==="user_reported_lab"?"Labtest (door gebruiker gemeld)":"Handmatig ingesteld"))+'<p class="v2-subtle">Testdatum: '+esc(reference.measured_on||"Niet opgegeven")+' · Lab-drempeltempo: '+esc(reference.threshold_pace_sec_km?Math.floor(reference.threshold_pace_sec_km/60)+":"+String(reference.threshold_pace_sec_km%60).padStart(2,"0")+"/km":"Niet opgegeven")+'. Deze persoonlijke referentie heeft voorrang op broninstellingen bij toekomstige analyses. Huidige berekeningen en zones blijven ongewijzigd.</p>':'<p class="v2-subtle">Geen persoonlijke drempelreferentie opgeslagen.</p>');
  const settings=thresholdSettingHistory(thresholdObservations);
  const paceText=n=>Math.floor(Math.round(n)/60)+":"+String(Math.round(n)%60).padStart(2,"0")+"/km";
  const historyPanel=panel("Intervals.icu · historische drempelinstellingen",'<p class="v2-subtle">'+settings.observations+' bronwaarnemingen op '+settings.days.length+' datums · '+settings.conflictDays+' datums met verschillende instellingen. Dit zijn instellingen, geen fysiologische drempeltests; de persoonlijke labreferentie blijft leidend.</p>'+table([...settings.days].reverse(),[["Datum",r=>date(r.date)],["LTHR",r=>r.hr.length?r.hr.join(" / ")+" bpm":"—"],["Drempeltempo",r=>r.pace.length?r.pace.map(paceText).join(" / "):"—"],["Waarnemingen",r=>r.observations],["Bewijs",r=>r.hr.length>1||r.pace.length>1?"Meerdere instellingen":"Broninstelling"]]));
  if(zoneSnapshot?.status!=="complete"){target.innerHTML=personal+'<p class="v2-subtle">Geen bevestigde Garmin-zone-instellingen beschikbaar.</p>'+historyPanel;return;}
  const stamp=new Date(zoneSnapshot.fetched_at).toLocaleString("nl-NL",{timeZone:"Europe/Amsterdam"});
  target.innerHTML=personal+'<p class="v2-subtle">Garmin-instellingen · '+esc(stamp)+' · alleen-lezen. De drempelhartslag is een configuratiewaarde, geen bewijs van een actuele fysiologische LT2. Bestaande analyses en zonecriteria zijn niet gewijzigd.</p>'
   +[["Hardlopen","running"],["Fietsen","cycling"]].map(([label,sport])=>{
    const z=zoneForSport(zoneSnapshot.zones,sport);
    return panel(label,z?grid(card("Max HF",fmt(z.max_hr_used)+" bpm")+card("Rust HF",fmt(z.resting_hr_used)+" bpm")+card("LTHR ingesteld",fmt(z.lactate_threshold_hr_used)+" bpm"))+'<p class="v2-subtle">'+esc(z.sport==="DEFAULT"?"Standaardprofiel gebruikt; geen apart loopprofiel.":"Sportspecifiek profiel.")+' Methode: '+esc(z.training_method||"—")+'</p>'+table(zoneRows(z),[["Zone",r=>"Z"+r.zone],["Hartslag",r=>r.upper===null?r.lower+"+ bpm":r.lower+"–"+r.upper+" bpm"]]):'<p class="v2-subtle">Geen bruikbaar profiel.</p>');
   }).join("")
   +panel("Historie van instellingen",'<p class="v2-subtle">Werkelijke waarnemingen vanaf de eerste import; geen terugberekende lactaatdrempeltests.</p>'+table(zoneHistory.flatMap(r=>(r.zones||[]).map(z=>({...z,date:r.observed_on}))),[["Datum",r=>date(r.date)],["Profiel",r=>r.sport],["LTHR ingesteld",r=>fmt(r.lactate_threshold_hr_used)],["Zonegrenzen",r=>(r.zone_floors||[]).join(" / ")]]))
   +historyPanel;
 }
 function qualityPage(){
  const target=el("v2SourceQualityContent");if(!target)return;
  if(!owner||qualityState!=="ready"||combinedState!=="ready"){target.innerHTML='<p class="v2-subtle" role="status">'+esc(msg(qualityState==="error"||combinedState==="error"?"error":owner?"loading":"idle"))+'</p>';return;}
  const complete=fitCoverage.filter(r=>r.stream_status==="complete"),coverage=fitCoverageSummary(fitCoverage);
  const runningZone2=zoneSnapshot?.status==="complete"?zoneRows(zoneForSport(zoneSnapshot.zones,"running")).find(z=>z.zone===2):null;
  const recognized=combined.map(w=>({...w,classification:recognizeSourceWorkout(w,{runningZone2})}));
  const checks=recognized.filter(w=>w.classification.confidence==="review");
  const latest=s=>s?new Date(s).toLocaleString("nl-NL",{timeZone:"Europe/Amsterdam"}):"—";
  const pace=v=>num(v)>0?Math.floor(Math.round(v)/60)+":"+String(Math.round(v)%60).padStart(2,"0")+"/km":"—";
  const mins=v=>num(v)===null?"—":fmt(num(v)/60,1)+" min";
  const km=v=>num(v)===null?"—":fmt(num(v)/1000,3)+" km";
  const pair=(a,b)=>a+" / "+b;
  const sourceRows=sourceStatus.map(s=>({...s,source:s.source==="intervals_icu"?"Intervals.icu":s.source}));
  const listed=fitCoverage.filter(r=>qualityFilter==="all"||(qualityFilter==="missing"?r.stream_status!=="complete":qualityFilter==="unresolved"?["ambiguous","distance_conflict"].includes(r.match_status):qualityFilter==="no_laps"?r.fit_status==="no_laps":qualityFilter==="garmin_only"?r.match_status==="garmin_only":r.stream_status==="complete"));
  const fields=[["Hartslag","hr"],["Snelheid","speed_mps"],["Afstand","distance_m"],["Cadans (FIT rpm)","cadence_rpm"],["Vermogen","power_w"],["Grondcontacttijd","ground_contact_ms"],["Verticale oscillatie","vertical_oscillation_mm"],["Staplengte","step_length_mm"],["Ademhaling","respiration_brpm"]];
  target.innerHTML=grid(card("Unieke sessies",combined.length)+card("Garmin gekoppeld",coverage.matched+" / "+coverage.total)+card("FIT-laps beschikbaar",coverage.laps+" / "+coverage.total,coverage.noLaps+" bestanden zonder laps")+card("FIT-streams",coverage.streams+" / "+coverage.total,coverage.missingStreams+" nog niet compleet")+card("Onzekere bronkoppelingen",coverage.unresolved)+card("Alleen Garmin",coverage.garminOnly)+card("Herkenning controleren",checks.length))
  +panel("Laatste bronupdates",table(sourceRows,[["Bron",r=>r.source],["Status",r=>r.status],["Laatste update",r=>latest(r.last_sync)],["Records",r=>r.record_count],["Webhooks geslaagd",r=>r.successful_webhooks??"—"],["Laatste webhook",r=>latest(r.last_webhook)]]))
  +panel("Server-side bronupdates",'<p class="v2-subtle">Onafhankelijke bronimport drie keer per dag. Strava: alleen ontbrekende workouts worden toegevoegd; bestaande bronrecords blijven intact. Intervals.icu: afzonderlijke samenvatting, geen overschrijving van bestaande trainingsbelasting.</p>'+table(providerStatus,[["Bron",r=>r.provider==="intervals_icu"?"Intervals.icu":"Strava"],["Status",r=>r.status],["Laatste controle",r=>latest(r.checked_at)],["Laatste geslaagde update",r=>latest(r.last_success_at)],["Records",r=>r.records]])+'<p class="v2-subtle">Strava-webhook: '+esc(webhookAudit?webhookAudit.status+" · "+latest(webhookAudit.checked_at):"Nog geen bevestigde abonnementscontrole")+'. Een configuratiecontrole bewijst nog geen ontvangen echte activiteit.</p>')
  +panel("Onafhankelijke bronvergelijking",'<p class="v2-subtle">Koppeling op bestaande bron-ID. Geen automatische koppeling bij afwijkende of onbekende ID. Duurdefinities kunnen verschillen.</p>'+table(providerComparison,[["Datum",r=>date(r.activity_date)],["Bron",r=>r.provider==="intervals_icu"?"Intervals.icu":"Strava"],["Activiteit",r=>r.title],["Koppeling",r=>r.match_status],["Duur bron / gecombineerd",r=>pair(mins(r.duration_seconds),mins(r.combined_duration_seconds))],["Afstand bron / gecombineerd",r=>pair(km(r.distance_m),km(r.combined_distance_m))],["HF bron / gecombineerd",r=>pair(fmt(r.avg_hr),fmt(r.combined_avg_hr))],["Load (bron / opgeslagen)",r=>pair(fmt(r.load),fmt(r.stored_intervals_load))]]))
  +panel("Garmin hartslagzone-instellingen",zoneSnapshot?.status==="complete"?'<p class="v2-subtle">Configuratie, niet een gevalideerde lactaattest of Training Readiness. Opgehaald '+esc(latest(zoneSnapshot.fetched_at))+'.</p>'+table(zoneSnapshot.zones||[],[["Sport",r=>r.sport||"—"],["Methode",r=>r.training_method||"—"],["Max HF",r=>fmt(r.max_hr_used)],["Rust HF",r=>fmt(r.resting_hr_used)],["LTHR gebruikt",r=>num(r.lactate_threshold_hr_used)>0?fmt(r.lactate_threshold_hr_used)+" bpm":"—"],["Zonegrenzen",r=>(r.zone_floors||[]).map(x=>fmt(x)).join(" / ")]]):'<p class="v2-subtle">Geen bevestigde zone-instellingen beschikbaar.</p>')
  +panel("Sensorbeschikbaarheid",table(fields.map(([label,key])=>({label,activities:complete.filter(r=>Number(r.coverage?.[key])>0).length,points:complete.reduce((n,r)=>n+(Number(r.coverage?.[key])||0),0)})),[["Meting",r=>r.label],["Activiteiten met meting",r=>r.activities+" / "+complete.length],["Meetpunten",r=>r.points]]))
  +panel("Garmin-broncontrole",'<div class="v2-filters"><label>Filter<select id="v2SourceQualityFilter">'+opt([["all","Alle activiteiten"],["missing","Streams ontbreken"],["unresolved","Onzekere koppeling"],["no_laps","Bestanden zonder laps"],["garmin_only","Alleen Garmin"],["complete","Streams beschikbaar"]],qualityFilter)+'</select></label></div><p class="v2-subtle">Bronrecords blijven bewaard. Geen automatische samenvoeging van onzekere koppelingen.</p>'+table(listed,[["Datum",r=>date(r.start_local?.slice(0,10))],["Activiteit",r=>r.activity_name],["Koppeling",r=>r.match_status],["FIT",r=>r.fit_status||"Nog niet opgehaald"],["Laps",r=>r.lap_count??"—"],["Streams",r=>r.stream_status||"Nog niet opgehaald"],["Meetpunten",r=>r.point_count??"—"]]))
  +panel("Bronvergelijking · metingen",'<p class="v2-subtle">Per rij: bestaand bronrecord / Garmin. Onzekere bronkoppelingen tonen geen geverifieerde vergelijking. Verschillende tijdsdefinities blijven afzonderlijk.</p>'+table(validationRows,[["Datum",r=>date(r.start_local?.slice(0,10))],["Activiteit",r=>r.activity_name],["Status",r=>r.match_status],["Bron",r=>r.match_status==="matched"?r.stored_source||"—":"—"],["Duur",r=>pair(mins(r.stored_duration_seconds),mins(r.garmin_duration_seconds))],["Afstand",r=>pair(km(r.stored_distance_m),km(r.garmin_distance_m))],["Gem. HF",r=>pair(fmt(r.stored_avg_hr),fmt(r.garmin_avg_hr))],["Pace opgeslagen / Garmin",r=>pair(pace(r.stored_pace_sec_km),pace(r.garmin_pace_sec_km))],["Timer / moving / elapsed",r=>[pace(r.timer_pace_seconds_per_km),pace(r.moving_pace_seconds_per_km),pace(r.elapsed_pace_seconds_per_km)].join(" / ")],["FIT-laps",r=>r.fit_lap_count??"—"],["Eenduidige laps",r=>r.fit_lap_count==null?"—":r.unique_lap_matches??"—"],["Duur / afstand / HF akkoord",r=>r.fit_lap_count==null||r.unique_lap_matches==null?"—":[r.duration_agrees,r.distance_agrees,r.hr_agrees].map(n=>n+"/"+r.unique_lap_matches).join(" · ")],["Laps review",r=>r.fit_lap_count==null?"—":r.laps_needing_review??"—"]]))
  +panel("Onzekere activiteit · bronbewijs",'<p class="v2-subtle">Een overeenkomend bron-ID bevestigt de herkomst, niet noodzakelijk dezelfde volledige trainingsduur. Kandidaten blijven apart totdat de reikwijdte van de opname duidelijk is.</p>'+table(unresolvedEvidence,[["Datum",r=>date(r.start_local?.slice(0,10))],["Bron",r=>r.source],["Training",r=>r.title],["Sport",r=>r.sport],["Garmin-ID bewijs",r=>r.intervals_garmin_id_matches?"Intervals.icu":r.strava_garmin_id_matches?"Strava":"Niet bevestigd"],["Duur bron (min)",r=>fmt(r.duration_min,1)],["Garmin timer / moving / elapsed (min)",r=>[r.garmin_timer_min,r.garmin_moving_min,r.garmin_elapsed_min].map(n=>fmt(n,1)).join(" / ")],["Afstand bron / Garmin (km)",r=>pair(fmt(r.distance_km,3),fmt(r.garmin_distance_km,3))],["HF bron / Garmin",r=>pair(fmt(r.avg_hr),fmt(r.garmin_avg_hr))]]))
  +panel("Onafhankelijke detailimport",'<p class="v2-subtle">Originele bronreeksen blijven afzonderlijk. Intervals.icu-intervallen zijn niet automatisch handmatig gemarkeerde laps.</p>'+table(["strava","intervals_icu"].map(provider=>({provider,rows:detailCoverage.filter(d=>d.provider===provider)})),[["Bron",r=>r.provider==="strava"?"Strava":"Intervals.icu"],["Bestanden met meetpunten",r=>r.rows.filter(d=>d.detail_status==="complete").length],["Meetpunten",r=>r.rows.reduce((n,d)=>n+(Number(d.point_count)||0),0)],["Intervallen",r=>r.rows.reduce((n,d)=>n+(Number(d.interval_count)||0),0)]]))
  +panel("Meetpunten · bronvergelijking",'<p class="v2-subtle">Alleen unieke, exact gelijke relatieve timestamps. De vergelijking is een waarneming op het aangegeven moment, geen bewijs van dezelfde absolute klok of onafhankelijke sensormeting. Ontbrekende metingen tellen niet mee.</p>'+table(sampleComparison,[["Activiteit",r=>fitCoverage.find(g=>g.activity_id===r.garmin_activity_id)?.activity_name||"Garmin-activiteit"],["Bron",r=>r.provider==="strava"?"Strava":"Intervals.icu"],["Exacte offsets",r=>r.metrics?.exact_offsets??"—"],["Bron / Garmin punten",r=>pair(r.metrics?.source_points??"—",r.metrics?.garmin_points??"—")],["HF ≤2 bpm",r=>r.metrics?.hr_pairs?pair(r.metrics.hr_agrees,r.metrics.hr_pairs):"—"],["Afstand ≤20 m",r=>r.metrics?.distance_pairs?pair(r.metrics.distance_agrees,r.metrics.distance_pairs):"—"],["Snelheid ≤0,15 m/s",r=>r.metrics?.speed_pairs?pair(r.metrics.speed_agrees,r.metrics.speed_pairs):"—"],["Vermogen ≤5 W",r=>r.metrics?.power_pairs?pair(r.metrics.power_agrees,r.metrics.power_pairs):"—"],["Gecontroleerd",r=>latest(r.compared_at)]]))
  +panel("FIT-meetpuntencontrole",'<p class="v2-subtle">Vergelijking met Garmin-activiteitssamenvatting. Gemiddelde HR uit samples is ongewogen; pauzes en onregelmatige meetfrequentie kunnen verschillen verklaren. Geen automatische correcties.</p>'+table(streamChecks,[["Datum",r=>date(r.start_local?.slice(0,10))],["Activiteit",r=>r.activity_name],["Meetpunten",r=>r.sample_count],["HF-punten",r=>r.hr_samples],["Tijd uit volgorde",r=>r.out_of_order],["Dubbele timestamps",r=>r.duplicate_offsets],["Grootste gat (s)",r=>fmt(r.longest_gap_s,1)],["Max HF verschil (bpm)",r=>fmt(r.max_hr_difference_bpm,1)],["Afstand verschil (m)",r=>fmt(r.max_distance_difference_m,1)],["Ongewogen HF verschil",r=>fmt(r.unweighted_hr_difference_bpm,1)]]))
  +panel("Trainingsherkenning · voorstel",'<p class="v2-subtle">Alleen labels en controle-indicaties. De bestaande analyse blijft ongewijzigd. Hartslag alleen bewijst geen trainingszone.</p>'+table(recognized.slice(0,100),[["Datum",r=>date(r.date)],["Training",r=>r.title],["Voorstel",r=>r.classification.label],["Zekerheid",r=>r.classification.confidence],["Reden",r=>r.classification.reason],["Bronnen",r=>(r.sources||[]).join(" + ")]]));
  target.querySelectorAll(":scope > .panel").forEach(card=>{
   const header=card.querySelector(".panel-header");
   const title=card.querySelector("h2")?.textContent||header?.querySelector(".panel-label")?.textContent||"Datacontrole";
   const details=document.createElement("details");details.className="panel v2-disclosure";
   const summary=document.createElement("summary"),strong=document.createElement("strong"),hint=document.createElement("span");
   strong.textContent=title;hint.textContent="Openen";summary.append(strong,hint);
   const content=document.createElement("div");content.className="v2-disclosure-content";
   [...card.children].forEach(child=>{if(child!==header)content.append(child);});
   details.append(summary,content);card.replaceWith(details);
  });

 }
 function paint(){profileZones();qualityPage();recovery();sportPage("running","v2RunningContent");sportPage("hyrox","v2HyroxContent");sportPage("strength","v2StrengthContent");sportPage("all","v2LoadContent");}
 function bind(){
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")syncOnOpen();});
  window.addEventListener("pageshow",()=>syncOnOpen());
  document.addEventListener("pointermove",e=>{const svg=e.target.closest?.(".v2-icu-chart");if(!svg)return;const rect=svg.getBoundingClientRect();const x=(e.clientX-rect.left)/Math.max(1,rect.width)*1100;const points=JSON.parse(svg.dataset.chartPoints||"[]");const index=Math.round((x-52)/Math.max(1,1100-52-32)*Math.max(1,points.length-1));selectIcuChartPoint(svg,index);});
  document.addEventListener("pointerdown",e=>{const svg=e.target.closest?.(".v2-icu-chart");if(!svg)return;const rect=svg.getBoundingClientRect();const x=(e.clientX-rect.left)/Math.max(1,rect.width)*1100;const points=JSON.parse(svg.dataset.chartPoints||"[]");const index=Math.round((x-52)/Math.max(1,1100-52-32)*Math.max(1,points.length-1));selectIcuChartPoint(svg,index);});
  document.addEventListener("pointerout",e=>{const svg=e.target.closest?.(".v2-icu-chart");if(!svg||svg.contains(e.relatedTarget))return;const points=JSON.parse(svg.dataset.chartPoints||"[]");selectIcuChartPoint(svg,points.length-1);});
  document.addEventListener("keydown",e=>{const svg=e.target.closest?.(".v2-icu-chart");if(!svg||!["ArrowLeft","ArrowRight"].includes(e.key))return;e.preventDefault();selectIcuChartPoint(svg,Number(svg.dataset.selectedIndex||0)+(e.key==="ArrowRight"?1:-1));});
  document.addEventListener("click",e=>{const b=e.target.closest("[data-v2-refresh],[data-v2-analysis],[data-v2-go],[data-v2-open],[data-v2-export-combined]");if(!b)return;if(b.hasAttribute("data-v2-export-combined"))exportCombined(b);else if(b.hasAttribute("data-v2-refresh"))refresh();else if(b.dataset.v2Analysis)analysis(b.dataset.v2Analysis);else if(b.dataset.v2Go)go(b.dataset.v2Go);else if(b.dataset.v2Open)openWorkout(b.dataset.v2Open);});
  document.addEventListener("change",e=>{if(e.target.id==="v2SourceQualityFilter"){qualityFilter=e.target.value;qualityPage();}else if(e.target.id==="v2RecoveryPeriod"){period=Number(e.target.value);recovery();}else if(e.target.id==="v2Metric"){metric=e.target.value;recovery();}else if(e.target.id==="v2RecoveryDay"){selected=e.target.value;recovery();}else if(e.target.hasAttribute("data-v2-sport-period")){sportPeriod=Number(e.target.value);paint();}});
 }
 return {bind,resetForUser,refresh};
}

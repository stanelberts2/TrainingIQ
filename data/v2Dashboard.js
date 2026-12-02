import {zoneRows,zoneForSport} from "./zoneProfile.js";
import {recognizeSourceWorkout} from "./sourceClassification.js";
import {amsterdamDay,shiftDay,num,mean,between,dailySeries,summary,volumeBins,lastMeasurement,exactCrossSourceDuplicates,classifyV2Workout,v2SourceQuality} from "./v2Helpers.js";
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt=(v,d=0)=>num(v)===null?"—":Number(v).toLocaleString("nl-NL",{minimumFractionDigits:d,maximumFractionDigits:d});
const duration=v=>num(v)===null?"—":Math.floor(Math.round(v)/60)+"u "+String(Math.round(v)%60).padStart(2,"0")+"m";
const date=d=>d?d.slice(8,10)+"-"+d.slice(5,7)+"-"+d.slice(0,4):"—";
const short=d=>d.slice(8,10)+"/"+d.slice(5,7);
const metrics=[["hrv_ms","Nachtelijke HRV","ms","#a8e97c"],["sleep_minutes","Slaapduur","min","#87b9ff"],["sleep_score","Slaapscore","/100","#b8a2ff"],["resting_hr_bpm","Rusthartslag","bpm","#ffad86"],["body_battery_max","Body Battery · maximum","/100","#74dbcf"],["body_battery_latest","Body Battery · laatst gemeten","/100","#7ce1c4"],["stress_avg","Gemiddelde stress","/100","#f6c970"],["hrv_weekly_ms","HRV 7-daags","ms","#a8e97c"],["garmin_vo2max_generic","VO₂max algemeen","ml/kg/min","#87b9ff"],["garmin_vo2max_cycling","VO₂max fietsen","ml/kg/min","#c4a4ff"]];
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
 let fitCoverage=[],sourceStatus=[],validationRows=[],streamChecks=[],zoneHistory=[],zoneSnapshot=null,qualityState="idle",qualityFilter="all",owner=null,token=0,garmin=[],workouts=[],combined=[],combinedState="idle",duplicatePairs=[],gs="idle",ws="idle",period=30,metric="hrv_ms",sportPeriod=28,selected="";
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
  if(!owner)return;const who=owner,id=++token;gs=ws="loading";garmin=[];workouts=[];combined=[];combinedState="loading";fitCoverage=[];sourceStatus=[];validationRows=[];streamChecks=[];zoneHistory=[];zoneSnapshot=null;qualityState="loading";duplicatePairs=[];paint();
  (async()=>{
   try{
    const {getSupabaseClient}=await import("../lib/supabase.js");const c=getSupabaseClient();if(!c)throw Error("Geen cloud");
    const {data,error}=await c.auth.getUser();if(error||data.user?.id!==who)throw Error("Geen sessie");
    const safe=()=>id===token&&owner===who&&getUser()?.id===who;
    await Promise.all([(async()=>{try{const [f,s,v,z,sc,zh]=await Promise.all([c.from("trainingiq_fit_coverage").select("activity_id,start_local,activity_name,activity_type,match_status,candidate_count,fit_status,lap_count,stream_status,point_count,coverage,stream_fetched_at,summary_fetched_at").eq("user_id",who).order("start_local",{ascending:false}).limit(1000),c.from("trainingiq_source_sync_status").select("source,status,last_sync,record_count,last_webhook,successful_webhooks").eq("user_id",who),c.from("trainingiq_activity_validation").select("activity_id,start_local,activity_name,match_status,stored_source,stored_duration_seconds,garmin_duration_seconds,moving_seconds,elapsed_seconds,stored_distance_m,garmin_distance_m,stored_avg_hr,garmin_avg_hr,stored_pace_sec_km,garmin_pace_sec_km,timer_pace_seconds_per_km,moving_pace_seconds_per_km,elapsed_pace_seconds_per_km,fit_lap_count,stored_lap_count,unique_lap_matches,duration_agrees,distance_agrees,hr_agrees,laps_needing_review").eq("user_id",who).order("start_local",{ascending:false}).limit(1000),c.from("garmin_hr_zone_snapshot").select("status,zones,fetched_at").eq("user_id",who).maybeSingle(),c.from("trainingiq_fit_stream_validation").select("activity_id,start_local,activity_name,sample_count,hr_samples,first_offset_s,last_offset_s,out_of_order,duplicate_offsets,longest_gap_s,unweighted_hr,sample_max_hr,max_recorded_distance_m,garmin_summary_avg_hr,garmin_summary_max_hr,garmin_summary_distance_m,garmin_elapsed_s,max_hr_difference_bpm,max_distance_difference_m,unweighted_hr_difference_bpm").eq("user_id",who).order("start_local",{ascending:false}).limit(1000),c.from("garmin_hr_zone_history").select("observed_on,fetched_at,zones").eq("user_id",who).order("observed_on",{ascending:false}).limit(365)]);if(f.error||s.error||v.error||z.error||sc.error||zh.error)throw Error("quality unavailable");if(!safe())return;fitCoverage=f.data||[];sourceStatus=s.data||[];validationRows=v.data||[];zoneSnapshot=z.data||null;streamChecks=sc.data||[];zoneHistory=zh.data||[];qualityState="ready";}catch{if(safe())qualityState="error";}if(safe())paint();})(),(async()=>{try{const rows=[];for(let offset=0;;offset+=250){const r=await c.from("trainingiq_combined_workouts").select("id,date,title,sport,sources,match_status,duration_min,distance_km,avg_hr,workout_type,duration_source,distance_source,avg_hr_source,title_source,intervals_load,garmin_fit_status,garmin_lap_count,stored_lap_count").eq("user_id",who).order("date",{ascending:false}).order("id").range(offset,offset+249);if(r.error)throw r.error;if(!safe())return;rows.push(...(r.data||[]));if((r.data||[]).length<250)break;}combined=rows;combinedState="ready";}catch{if(safe())combinedState="error";}if(safe())paint();})(),(async()=>{try{const r=await c.from("garmin_recovery_overview").select("calendar_date,last_synced_at,hrv_ms,hrv_weekly_ms,hrv_status,sleep_minutes,sleep_score,deep_sleep_minutes,rem_sleep_minutes,resting_hr_bpm,body_battery_max,body_battery_latest,body_battery_charged,body_battery_drained,stress_avg,garmin_vo2max_generic,garmin_vo2max_cycling").eq("user_id",who).order("calendar_date",{ascending:false}).limit(100);if(r.error)throw r.error;if(!safe())return;garmin=r.data||[];gs="ready";if(!garmin.some(x=>x.calendar_date===selected))selected=garmin[0]?.calendar_date||"";}catch{if(safe())gs="error";}if(safe())paint();})(),(async()=>{try{const result=[];for(let offset=0;;offset+=250){const r=await c.from("workouts").select("id,date,start_time,title,sport,source,workout_type,duration_min,distance_km,avg_hr,workout_segments(name,segment_type,sets,reps,weight_kg)").eq("user_id",who).gte("date",shiftDay(amsterdamDay(),-89)).order("date",{ascending:false}).order("id").range(offset,offset+249);if(r.error)throw r.error;if(!safe())return;result.push(...(r.data||[]));if((r.data||[]).length<250)break;}const deduped=exactCrossSourceDuplicates(result);workouts=deduped.rows;duplicatePairs=deduped.pairs;ws="ready";}catch{if(safe())ws="error";}if(safe())paint();})()]);
   }catch{if(id===token&&owner===who){gs=ws="error";combinedState="error";qualityState="error";paint();}}
  })();
 }
 function resetForUser(uid){if(owner===uid)return;owner=uid;token++;syncGeneration++;syncBusy=false;lastAttempt=0;syncState="";garmin=[];workouts=[];combined=[];combinedState="loading";fitCoverage=[];sourceStatus=[];validationRows=[];streamChecks=[];zoneHistory=[];zoneSnapshot=null;qualityState="loading";duplicatePairs=[];selected="";gs=ws="idle";paint();if(uid){refresh();syncOnOpen();}}
 const msg=s=>s==="loading"?"Gegevens ophalen…":s==="error"?"Gegevens niet beschikbaar. Probeer opnieuw.":s==="ready"?"Geen gegevens in deze periode.":"Log in om je gegevens te bekijken.";
 function recovery(){
  const target=el("v2RecoveryContent"),dash=el("v2DashboardRecovery");if(!target||!dash)return;const latest=garmin[0],today=amsterdamDay();
  if(!owner||!latest){target.innerHTML=dash.innerHTML='<p class="v2-empty" role="status">'+esc(msg(gs))+'</p>'+syncNote();return;}
  const end=latest.calendar_date,start=shiftDay(end,-period+1),range=between(garmin,start,end),stamp=latest.last_synced_at?new Date(latest.last_synced_at).toLocaleString("nl-NL",{timeZone:"Europe/Amsterdam"}):"onbekend";
  const fresh='<p class="v2-subtle">Garmin · laatst beschikbare datum '+esc(date(end))+' · opgehaald '+esc(stamp)+(end<today?' · geen meting voor vandaag':'')+'. Dagwaarden kunnen nog veranderen.</p>'+syncNote();
  dash.innerHTML=grid(metrics.slice(0,4).map(([k,n,u])=>card(n,val(k,latest[k],u),date(end))).join(""))+fresh;
  const chosen=metrics.find(m=>m[0]===metric)||metrics[0],day=garmin.find(r=>r.calendar_date===selected)||latest;
  const dayRows=[["Nachtelijke HRV",val("hrv_ms",day.hrv_ms,"ms")],["HRV-status",day.hrv_status||"—"],["Slaapduur",duration(day.sleep_minutes)],["Slaapscore",fmt(day.sleep_score)],["Diepe slaap",duration(day.deep_sleep_minutes)],["REM-slaap",duration(day.rem_sleep_minutes)],["Rusthartslag",val("resting_hr_bpm",day.resting_hr_bpm,"bpm")],["Body Battery maximum",fmt(day.body_battery_max)],["Body Battery laatste meting",fmt(day.body_battery_latest)],["Body Battery opgeladen",fmt(day.body_battery_charged)],["Body Battery verbruikt",fmt(day.body_battery_drained)],["Gemiddelde stress",fmt(day.stress_avg)]];
  target.innerHTML=fresh+grid(metrics.slice(0,6).map(([k,n,u])=>card(n,val(k,latest[k],u),"7-daags gemiddelde: "+val(k,mean(between(garmin,shiftDay(end,-6),end).map(r=>r[k])),u))).join(""))+
  '<article class="panel"><div class="panel-header"><h2>'+esc(chosen[1])+'</h2><div class="v2-filters"><label>Periode<select id="v2RecoveryPeriod">'+opt([7,30,90].map(n=>[n,n+" dagen"]),period)+'</select></label><label>Meting<select id="v2Metric">'+opt(metrics.map(([k,n])=>[k,n]),metric)+'</select></label></div></div><p class="v2-subtle">'+date(start)+' t/m '+date(end)+' · gemiddelde beschikbare waarden: '+esc(val(chosen[0],mean(range.map(r=>r[chosen[0]])),chosen[2]))+'</p>'+chart(range,chosen[0],start,end,chosen[3],chosen[2])+'</article>'+
  grid(metrics.slice(8).map(([k,n,u])=>{const m=lastMeasurement(garmin,k);return card(n,m?val(k,m.value,u):"—",m?"Laatste meting "+date(m.date):"Geen meting");}).join(""))+
  '<article class="panel"><div class="panel-header"><h2>Dagdetail</h2><label>Datum<select id="v2RecoveryDay">'+opt(garmin.map(r=>[r.calendar_date,date(r.calendar_date)]),day.calendar_date)+'</select></label></div><dl class="v2-day-grid">'+dayRows.map(([n,v])=>'<div><dt>'+esc(n)+'</dt><dd>'+esc(v)+'</dd></div>').join("")+'</dl><p class="v2-subtle">Garmin-schattingen, geen medische beoordeling. Training Readiness en lactaatdrempel zijn nog niet geïntegreerd.</p></article>';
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
  const today=amsterdamDay(),start=shiftDay(today,-sportPeriod+1),rows=between(workouts,start,today,"date").filter(w=>sport==="all"||classifyV2Workout(w).sport===sport),s=summary(rows),bins=volumeBins(rows,start,today),max=Math.max(1,...bins.map(b=>b.minutes??0)),recent=rows.slice(0,15);
  const sports=sport==="all"?grid(Object.keys(labels).map(k=>{const a=summary(rows.filter(w=>classifyV2Workout(w).sport===k));return card(labels[k],duration(a.minutes),a.count+" sessies");}).join("")):"";
  const bar='<div class="v2-bars">'+bins.map(b=>'<div class="v2-bar-row"><span>'+short(b.date)+'</span><div class="v2-bar-track"><div style="width:'+(100*(b.minutes??0)/max)+'%"></div></div><strong>'+esc(b.count===0?"0u":duration(b.minutes))+'</strong><small>'+b.count+' sessies'+(b.count>b.durationCount?' · duur deels onbekend':'')+'</small></div>').join("")+'</div>';
  const strength=sport==="strength"?rows.flatMap(w=>(w.workout_segments||[]).filter(x=>x.segment_type==="strength").map(x=>({...x,date:w.date}))).slice(0,30):[];
  const quality=v2SourceQuality(rows);
  const issues=[["Duur ontbreekt",quality.missingDuration],["Loopafstand ontbreekt",quality.missingRunningDistance],["Loophartslag ontbreekt/ongeldig",quality.missingRunningHr]];
  const qualityNote=panel("Bronkwaliteit",grid(issues.map(([label,items])=>card(label,items.length)).join(""))+'<p class="v2-subtle">Ontbrekende waarden worden niet ingevuld. Deze controle gaat alleen over de geselecteerde periode; bronvergelijking met Garmin is een aparte controle.</p>');
  const combinedRows=between(combined,start,today,"date").filter(w=>sport==="all"||w.sport===sport);
  const combinedNote=panel("Gecombineerde brondata",combinedState!=="ready"?'<p class="v2-subtle">'+esc(msg(combinedState))+'</p>':grid(card("Unieke sessies",combinedRows.length)+card("Met Garmin",combinedRows.filter(w=>(w.sources||[]).includes("garmin")).length)+card("Met Intervals.icu",combinedRows.filter(w=>(w.sources||[]).includes("intervals_icu")).length))+'<button class="ghost-button" data-v2-export-combined>Exporteer 90 dagen (JSON)</button><p class="v2-subtle">Nieuwe leeslaag, los van bestaande analyses. Garmin-timertijd, afstand en hartslag hebben waar beschikbaar voorrang; herkenbare hartslagcorrecties blijven leidend. Bronrecords worden niet overschreven.</p>'+table(combinedRows.slice(0,20),[["Datum",r=>date(r.date)],["Training",r=>r.title],["Bronnen",r=>(r.sources||[]).join(" + ")],["Duur",r=>duration(r.duration_min)+" · "+(r.duration_source||"—")],["Afstand",r=>r.distance_km===null?"—":fmt(r.distance_km,2)+" km · "+(r.distance_source||"—")],["HF",r=>r.avg_hr===null?"—":fmt(r.avg_hr)+" · "+(r.avg_hr_source||"—")],["FIT-laps",r=>r.garmin_lap_count??"—"],["Intervals-belasting",r=>fmt(r.intervals_load,1)]]));
  const matchingPairs=duplicatePairs.filter(({primary:p})=>p.date>=start&&p.date<=today&&(sport==="all"||classifyV2Workout(p).sport===sport));
  const duplicateNote=matchingPairs.length?panel("Dubbele bronrecords",'<p class="v2-subtle">'+matchingPairs.length+' sessies zijn één keer meegeteld. Beide bronrecords blijven bewaard; alleen vrijwel identieke sessies met dezelfde starttijd worden samengenomen.</p>'+table(matchingPairs,[["Datum",p=>date(p.primary.date)],["Meegeteld",p=>p.primary.title+" · "+p.primary.source],["Tweede bron",p=>p.secondary.title+" · "+p.secondary.source]])+'<div class="v2-recent-links">'+matchingPairs.flatMap(p=>[p.primary,p.secondary]).map(w=>'<button class="ghost-button" data-v2-open="'+esc(w.id)+'">'+esc(w.source+" · "+w.title)+'</button>').join("")+'</div>'):"";
  node.innerHTML='<div class="v2-filters"><label>Periode<select data-v2-sport-period>'+opt([7,28,90].map(n=>[n,n+" dagen"]),sportPeriod)+'</select></label><span class="v2-subtle">'+date(start)+' t/m '+date(today)+' · cloudlogboek</span></div>'+grid(card("Trainingen",s.count)+card("Trainingsduur",duration(s.minutes),s.durationCount+" met duur")+(sport==="running"?card("Loopafstand",s.km===null?"—":fmt(s.km,1)+" km",s.distanceCount+" met afstand"):card("Gem. sessiehartslag",val("",mean(rows.map(r=>num(r.avg_hr)>0?r.avg_hr:null)),"bpm"),"Ongewogen gemiddelde"))+card("Laatste sessie",recent[0]?date(recent[0].date):"—"))+sports+panel("Volume per 7 dagen",bar)+panel("Recente sessies",table(recent,[["Datum",r=>date(r.date)],["Training",r=>r.title],["Type",r=>classifyV2Workout(r).label],["Duur",r=>duration(r.duration_min)],["Afstand",r=>num(r.distance_km)>0?fmt(r.distance_km,1)+" km":"—"],["Gem. HF",r=>num(r.avg_hr)>0?fmt(r.avg_hr)+" bpm":"—"]],"Geen trainingen in deze periode.")+'<div class="v2-recent-links">'+recent.map(w=>'<button class="ghost-button" data-v2-open="'+esc(w.id)+'">'+esc(date(w.date)+" · "+w.title)+'</button>').join("")+'</div>')+(sport==="strength"?panel("Krachtoefeningen",table(strength,[["Datum",r=>date(r.date)],["Oefening",r=>r.name],["Sets",r=>fmt(r.sets)],["Herhalingen",r=>fmt(r.reps)],["Gewicht",r=>val("",r.weight_kg,"kg")]],"Geen gestructureerde oefeningen vastgelegd.")):"")+qualityNote+duplicateNote+combinedNote;
 }


 function profileZones(){
  const target=el("v2ZoneProfile");if(!target)return;
  if(!owner||qualityState!=="ready"){target.innerHTML='<p class="v2-subtle" role="status">'+esc(msg(owner?qualityState:"idle"))+'</p>';return;}
  if(zoneSnapshot?.status!=="complete"){target.innerHTML='<p class="v2-subtle">Geen bevestigde Garmin-zone-instellingen beschikbaar.</p>';return;}
  const stamp=new Date(zoneSnapshot.fetched_at).toLocaleString("nl-NL",{timeZone:"Europe/Amsterdam"});
  target.innerHTML='<p class="v2-subtle">Garmin-instellingen · '+esc(stamp)+' · alleen-lezen. De drempelhartslag is een configuratiewaarde, geen bewijs van een actuele fysiologische LT2. Bestaande analyses en zonecriteria zijn niet gewijzigd.</p>'
   +[["Hardlopen","running"],["Fietsen","cycling"]].map(([label,sport])=>{
    const z=zoneForSport(zoneSnapshot.zones,sport);
    return panel(label,z?grid(card("Max HF",fmt(z.max_hr_used)+" bpm")+card("Rust HF",fmt(z.resting_hr_used)+" bpm")+card("LTHR ingesteld",fmt(z.lactate_threshold_hr_used)+" bpm"))+'<p class="v2-subtle">'+esc(z.sport==="DEFAULT"?"Standaardprofiel gebruikt; geen apart loopprofiel.":"Sportspecifiek profiel.")+' Methode: '+esc(z.training_method||"—")+'</p>'+table(zoneRows(z),[["Zone",r=>"Z"+r.zone],["Hartslag",r=>r.upper===null?r.lower+"+ bpm":r.lower+"–"+r.upper+" bpm"]]):'<p class="v2-subtle">Geen bruikbaar profiel.</p>');
   }).join("")
   +panel("Historie van instellingen",'<p class="v2-subtle">Werkelijke waarnemingen vanaf de eerste import; geen terugberekende lactaatdrempeltests.</p>'+table(zoneHistory.flatMap(r=>(r.zones||[]).map(z=>({...z,date:r.observed_on}))),[["Datum",r=>date(r.date)],["Profiel",r=>r.sport],["LTHR ingesteld",r=>fmt(r.lactate_threshold_hr_used)],["Zonegrenzen",r=>(r.zone_floors||[]).join(" / ")]]));
 }
 function qualityPage(){
  const target=el("v2SourceQualityContent");if(!target)return;
  if(!owner||qualityState!=="ready"||combinedState!=="ready"){target.innerHTML='<p class="v2-subtle" role="status">'+esc(msg(qualityState==="error"||combinedState==="error"?"error":owner?"loading":"idle"))+'</p>';return;}
  const complete=fitCoverage.filter(r=>r.stream_status==="complete"),laps=fitCoverage.filter(r=>["complete","no_laps"].includes(r.fit_status));
  const links=fitCoverage.filter(r=>r.match_status==="matched"),unresolved=fitCoverage.filter(r=>["ambiguous","distance_conflict"].includes(r.match_status));
  const recognized=combined.map(w=>({...w,classification:recognizeSourceWorkout(w)}));
  const checks=recognized.filter(w=>w.classification.confidence==="review");
  const latest=s=>s?new Date(s).toLocaleString("nl-NL",{timeZone:"Europe/Amsterdam"}):"—";
  const pace=v=>num(v)>0?Math.floor(Math.round(v)/60)+":"+String(Math.round(v)%60).padStart(2,"0")+"/km":"—";
  const mins=v=>num(v)===null?"—":fmt(num(v)/60,1)+" min";
  const km=v=>num(v)===null?"—":fmt(num(v)/1000,3)+" km";
  const pair=(a,b)=>a+" / "+b;
  const sourceRows=sourceStatus.map(s=>({...s,source:s.source==="intervals_icu"?"Intervals.icu":s.source}));
  const listed=fitCoverage.filter(r=>qualityFilter==="all"||(qualityFilter==="missing"?r.stream_status!=="complete":qualityFilter==="unresolved"?["ambiguous","distance_conflict"].includes(r.match_status):r.stream_status==="complete"));
  const fields=[["Hartslag","hr"],["Snelheid","speed_mps"],["Afstand","distance_m"],["Cadans (FIT rpm)","cadence_rpm"],["Vermogen","power_w"],["Grondcontacttijd","ground_contact_ms"],["Verticale oscillatie","vertical_oscillation_mm"],["Staplengte","step_length_mm"],["Ademhaling","respiration_brpm"]];
  target.innerHTML=grid(card("Unieke sessies",combined.length)+card("Garmin gekoppeld",links.length+" / "+fitCoverage.length)+card("FIT-laps",laps.length+" / "+fitCoverage.length)+card("FIT-streams",complete.length+" / "+fitCoverage.length)+card("Onzekere bronkoppelingen",unresolved.length)+card("Herkenning controleren",checks.length))
  +panel("Laatste bronupdates",table(sourceRows,[["Bron",r=>r.source],["Status",r=>r.status],["Laatste update",r=>latest(r.last_sync)],["Records",r=>r.record_count],["Webhooks geslaagd",r=>r.successful_webhooks??"—"],["Laatste webhook",r=>latest(r.last_webhook)]]))
  +panel("Garmin hartslagzone-instellingen",zoneSnapshot?.status==="complete"?'<p class="v2-subtle">Configuratie, niet een gevalideerde lactaattest of Training Readiness. Opgehaald '+esc(latest(zoneSnapshot.fetched_at))+'.</p>'+table(zoneSnapshot.zones||[],[["Sport",r=>r.sport||"—"],["Methode",r=>r.training_method||"—"],["Max HF",r=>fmt(r.max_hr_used)],["Rust HF",r=>fmt(r.resting_hr_used)],["LTHR gebruikt",r=>num(r.lactate_threshold_hr_used)>0?fmt(r.lactate_threshold_hr_used)+" bpm":"—"],["Zonegrenzen",r=>(r.zone_floors||[]).map(x=>fmt(x)).join(" / ")]]):'<p class="v2-subtle">Geen bevestigde zone-instellingen beschikbaar.</p>')
  +panel("Sensorbeschikbaarheid",table(fields.map(([label,key])=>({label,activities:complete.filter(r=>Number(r.coverage?.[key])>0).length,points:complete.reduce((n,r)=>n+(Number(r.coverage?.[key])||0),0)})),[["Meting",r=>r.label],["Activiteiten met meting",r=>r.activities+" / "+complete.length],["Meetpunten",r=>r.points]]))
  +panel("Garmin-broncontrole",'<div class="v2-filters"><label>Filter<select id="v2SourceQualityFilter">'+opt([["all","Alle activiteiten"],["missing","Streams ontbreken"],["unresolved","Onzekere koppeling"],["complete","Streams beschikbaar"]],qualityFilter)+'</select></label></div><p class="v2-subtle">Bronrecords blijven bewaard. Geen automatische samenvoeging van onzekere koppelingen.</p>'+table(listed,[["Datum",r=>date(r.start_local?.slice(0,10))],["Activiteit",r=>r.activity_name],["Koppeling",r=>r.match_status],["FIT",r=>r.fit_status||"Nog niet opgehaald"],["Laps",r=>r.lap_count??"—"],["Streams",r=>r.stream_status||"Nog niet opgehaald"],["Meetpunten",r=>r.point_count??"—"]]))
  +panel("Bronvergelijking · metingen",'<p class="v2-subtle">Per rij: bestaand bronrecord / Garmin. Onzekere bronkoppelingen tonen geen geverifieerde vergelijking. Verschillende tijdsdefinities blijven afzonderlijk.</p>'+table(validationRows,[["Datum",r=>date(r.start_local?.slice(0,10))],["Activiteit",r=>r.activity_name],["Status",r=>r.match_status],["Bron",r=>r.match_status==="matched"?r.stored_source||"—":"—"],["Duur",r=>pair(mins(r.stored_duration_seconds),mins(r.garmin_duration_seconds))],["Afstand",r=>pair(km(r.stored_distance_m),km(r.garmin_distance_m))],["Gem. HF",r=>pair(fmt(r.stored_avg_hr),fmt(r.garmin_avg_hr))],["Pace opgeslagen / Garmin",r=>pair(pace(r.stored_pace_sec_km),pace(r.garmin_pace_sec_km))],["Timer / moving / elapsed",r=>[pace(r.timer_pace_seconds_per_km),pace(r.moving_pace_seconds_per_km),pace(r.elapsed_pace_seconds_per_km)].join(" / ")],["FIT-laps",r=>r.fit_lap_count??"—"],["Eenduidige laps",r=>r.fit_lap_count==null?"—":r.unique_lap_matches??"—"],["Duur / afstand / HF akkoord",r=>r.fit_lap_count==null||r.unique_lap_matches==null?"—":[r.duration_agrees,r.distance_agrees,r.hr_agrees].map(n=>n+"/"+r.unique_lap_matches).join(" · ")],["Laps review",r=>r.fit_lap_count==null?"—":r.laps_needing_review??"—"]]))
  +panel("FIT-meetpuntencontrole",'<p class="v2-subtle">Vergelijking met Garmin-activiteitssamenvatting. Gemiddelde HR uit samples is ongewogen; pauzes en onregelmatige meetfrequentie kunnen verschillen verklaren. Geen automatische correcties.</p>'+table(streamChecks,[["Datum",r=>date(r.start_local?.slice(0,10))],["Activiteit",r=>r.activity_name],["Meetpunten",r=>r.sample_count],["HF-punten",r=>r.hr_samples],["Tijd uit volgorde",r=>r.out_of_order],["Dubbele timestamps",r=>r.duplicate_offsets],["Grootste gat (s)",r=>fmt(r.longest_gap_s,1)],["Max HF verschil (bpm)",r=>fmt(r.max_hr_difference_bpm,1)],["Afstand verschil (m)",r=>fmt(r.max_distance_difference_m,1)],["Ongewogen HF verschil",r=>fmt(r.unweighted_hr_difference_bpm,1)]]))
  +panel("Trainingsherkenning · voorstel",'<p class="v2-subtle">Alleen labels en controle-indicaties. De bestaande analyse blijft ongewijzigd. Hartslag alleen bewijst geen trainingszone.</p>'+table(recognized.slice(0,100),[["Datum",r=>date(r.date)],["Training",r=>r.title],["Voorstel",r=>r.classification.label],["Zekerheid",r=>r.classification.confidence],["Reden",r=>r.classification.reason],["Bronnen",r=>(r.sources||[]).join(" + ")]]));
 }
 function paint(){profileZones();qualityPage();recovery();sportPage("running","v2RunningContent");sportPage("hyrox","v2HyroxContent");sportPage("strength","v2StrengthContent");sportPage("all","v2LoadContent");}
 function bind(){
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")syncOnOpen();});
  window.addEventListener("pageshow",()=>syncOnOpen());
  document.addEventListener("click",e=>{const b=e.target.closest("[data-v2-refresh],[data-v2-analysis],[data-v2-go],[data-v2-open],[data-v2-export-combined]");if(!b)return;if(b.hasAttribute("data-v2-export-combined"))exportCombined(b);else if(b.hasAttribute("data-v2-refresh"))refresh();else if(b.dataset.v2Analysis)analysis(b.dataset.v2Analysis);else if(b.dataset.v2Go)go(b.dataset.v2Go);else if(b.dataset.v2Open)openWorkout(b.dataset.v2Open);});
  document.addEventListener("change",e=>{if(e.target.id==="v2SourceQualityFilter"){qualityFilter=e.target.value;qualityPage();}else if(e.target.id==="v2RecoveryPeriod"){period=Number(e.target.value);recovery();}else if(e.target.id==="v2Metric"){metric=e.target.value;recovery();}else if(e.target.id==="v2RecoveryDay"){selected=e.target.value;recovery();}else if(e.target.hasAttribute("data-v2-sport-period")){sportPeriod=Number(e.target.value);paint();}});
 }
 return {bind,resetForUser,refresh};
}

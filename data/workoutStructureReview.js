import {isRacePaceWorkout,isCompromisedWorkout,sourceDescription,parseCompromisedDescription,alignCompromisedLaps,reconstructRacePaceBlocks,targetRepeatDistance} from "./workoutIntent.js";
import {getPreferredAnalysisLaps} from "./analysisLaps.js";
const append=(parent,tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=String(text);parent.append(e);return e;};
const clock=n=>{const s=Math.round(Number(n));return Number.isFinite(s)&&s>0?Math.floor(s/60)+":"+String(s%60).padStart(2,"0"):"—";};
const bounded=(v,max)=>v===""?null:Number.isFinite(Number(v))&&Number(v)>=0&&Number(v)<=max?Number(v):null;
function fitLaps(rows){
 const valid=Array.isArray(rows)?rows.filter(r=>Number(r.timer_seconds)>0&&Number(r.distance_meters)>=0):[];
 const origin=Date.parse(valid[0]?.start_time);
 return valid.map((r,i)=>({intervalIndex:i+1,startOffsetSeconds:Number.isFinite(origin)?(Date.parse(r.start_time)-origin)/1000:0,durationSeconds:Number(r.timer_seconds),distanceMeters:Number(r.distance_meters),avgHr:r.avg_hr}));
}
export async function mountWorkoutStructureReview({target,workout,owner,load,save,active}){
 if(!target||!owner||(!isRacePaceWorkout(workout)&&!isCompromisedWorkout(workout)))return;
 target.replaceChildren();const status=append(target,"p","Brongegevens laden…");status.setAttribute("role","status");
 let data;try{data=await load(owner,workout.id);}catch{data={error:true};}
 if(!target.isConnected||!active())return;
 target.replaceChildren();
 const source=data?.source||{},saved=data?.saved;
 if(data?.error)append(target,"p","Broncontrole niet volledig beschikbaar. Alleen lokale brongegevens getoond.");
 if(isRacePaceWorkout(workout)&&!isCompromisedWorkout(workout)){
  append(target,"strong","Race pace · werkelijke blokken (voorstel)");
  const fit=fitLaps(source.garmin_laps),selection=getPreferredAnalysisLaps(workout);
  const laps=fit.length?fit:selection.laps;
  const title=source.garmin_title||workout.title;
  const targetDistance=targetRepeatDistance({title});
  const blocks=reconstructRacePaceBlocks(laps,targetDistance);
  append(target,"p",(fit.length?"Originele Garmin FIT-laps":"Fallback: "+selection.source)+" · Op basis van tijd, afstand en tempo. Controleer het voorstel; geen automatische wijziging van de trainingsdata.");
  if(source.strava_description)append(target,"p","Strava-beschrijving: "+source.strava_description);
  const work=blocks.filter(b=>b.role==="work"&&(!targetDistance||Math.abs(b.distanceMeters-targetDistance)<=targetDistance*.1));
  if(targetDistance)append(target,"p",work.length+" volledige kandidaat-werkblokken van "+Math.round(targetDistance)+" m. Titel is niet het bewijs voor voltooide herhalingen.");
  const table=append(target,"div");table.className="workout-detail-table";
  const labels={work:"Werk",warmup:"Warming-up",recovery:"Herstel",cooldown:"Cooling-down",unknown:"Onbekend"};
  const head=append(table,"div");head.className="workout-detail-row workout-detail-head";["Blok","Tijd","Afstand","Pace","Gem. HF"].forEach(x=>append(head,"span",x));
  for(const b of blocks){const row=append(table,"div");row.className="workout-detail-row";
   [labels[b.role],clock(b.durationSeconds),Math.round(b.distanceMeters)+" m",b.distanceMeters>0?clock(b.durationSeconds*1000/b.distanceMeters)+"/km":"—",b.avgHr??"—"].forEach(x=>append(row,"span",x));}
  return;
 }
 append(target,"strong","Compromised running · trainingsstructuur");
 append(target,"p","Loopafstand uit je beschrijving; tijd uit de originele laps. Transitions blijven afzonderlijk. Vul zelf stationsafstanden en herhalingen in; deze worden niet uit loopband-GPS afgeleid.");
 const fit=fitLaps(source.garmin_laps),selection=getPreferredAnalysisLaps(workout);
 const lapSource=fit.length?"garmin_fit":selection.source;
 // Automatic splits are not reliable evidence of station/transition boundaries.
 const laps=fit.length?fit:selection.source==="strava"||selection.source==="intervals_icu_manual"?selection.laps:[];
 const alignmentStatus=append(target,"p");
 const desc=append(target,"textarea");desc.rows=5;desc.maxLength=10000;desc.setAttribute("aria-label","Trainingsbeschrijving");desc.value=saved?.description??source.strava_description??sourceDescription(workout);
 const parse=append(target,"button","Lees beschrijving");parse.type="button";parse.className="ghost-button compact-button";parse.textContent="Koppel beschrijving aan laps";
 const box=append(target,"div");box.className="workout-detail-table";
 const add=append(target,"button","Voeg onderdeel toe");add.type="button";add.className="ghost-button compact-button";
 const button=append(target,"button","Sla uitgevoerde blokken op");button.type="button";button.className="primary-button compact-button";button.disabled=Boolean(data?.error);
 const message=append(target,"p");message.setAttribute("role","status");
 let rows=[];
 function capture(){return rows.map(({base,label,distance,duration,reps})=>{
  const d=distance?bounded(distance.value,100000):null,t=bounded(duration.value,86400);
  return {...base,label:label.value.slice(0,120),actualDistanceMeters:d,actualDurationSeconds:t,
   actualReps:reps?bounded(reps.value,100000):null,
   distanceSource:d===null?null:d===base.actualDistanceMeters?(base.distanceSource||"user_entered"):"user_entered",
   durationSource:t===null?null:t===base.actualDurationSeconds?(base.durationSource||"user_entered"):"user_entered"};
 });}
 function render(blocks){
  box.replaceChildren();rows=[];
  for(const base of blocks.slice(0,200)){
   const row=append(box,"div");row.className="workout-detail-section";
   const transition=base.exercise==="transition",run=base.exercise==="run";
   const label=append(row,"input");label.value=base.label||"Onderdeel";label.maxLength=120;label.setAttribute("aria-label","Onderdeel");
   append(row,"p",[
    base.sourceLapIndex!=null?"Lap "+base.sourceLapIndex+" · "+(base.durationSource==="garmin_fit"?"Garmin FIT":base.durationSource==="strava"?"Strava":base.durationSource==="user_entered"?"handmatig gecorrigeerd":"lapbron"):null,
    run&&base.distanceSource==="description_assumed"?"Afstand uit beschrijving":null,
    !run&&!transition&&base.durationSeconds!=null?"Gepland "+clock(base.durationSeconds):null,
    !run&&!transition&&base.reps!=null?"Gepland "+base.reps+" reps":null,
    base.review?"Controleer de beschrijving":null
   ].filter(Boolean).join(" · "));
   const grid=append(row,"div");grid.className="z2-detail-grid";
   const field=(title,value,max,step="1")=>{const lab=append(grid,"label",title);const e=append(lab,"input");e.type="number";e.min="0";e.max=String(max);e.step=step;e.value=value??"";return e;};
   const distance=transition?null:field(run?"Loopafstand (m)":"Uitgevoerd (m)",base.actualDistanceMeters,100000,"any");
   const duration=field("Tijd (s)",base.actualDurationSeconds,86400,"any");
   const reps=transition||run?null:field("Uitgevoerd (reps)",base.actualReps,100000);
   const summary=append(row,"p");
   function refresh(){const d=Number(distance?.value),t=Number(duration.value);summary.textContent=[t>0?"Tijd: "+clock(t):null,run&&d>0&&t>0?"Pace: "+clock(t*1000/d)+"/km":null,base.measuredAvgHr!=null?"Gem. HF: "+Math.round(base.measuredAvgHr)+" bpm":null].filter(Boolean).join(" · ");}
   distance?.addEventListener("input",refresh);duration.addEventListener("input",refresh);refresh();
   rows.push({base,label,distance,duration,reps});
  }
 }
 function align(){
  const result=alignCompromisedLaps(parseCompromisedDescription(desc.value),laps,lapSource);
  alignmentStatus.textContent=result.matched?"Laps gekoppeld: "+laps.length+" gemeten laps, inclusief transitions. Controleer en sla op.":result.reason+" Loopafstanden uit beschrijving zijn ingevuld; tijden niet automatisch toegewezen.";
  return result.blocks;
 }
 if(Array.isArray(saved?.blocks)&&saved.blocks.length){
  render(saved.blocks);
  alignmentStatus.textContent="Eerder opgeslagen blokken behouden. Je kunt de laps opnieuw koppelen; ingevulde stationswaarden worden waar mogelijk behouden.";
 }else render(align());
 parse.addEventListener("click",()=>{
  const existing=capture(),next=align();
  const oldMain=existing.filter(b=>b.exercise!=="transition"),newMain=next.filter(b=>b.exercise!=="transition");
  const same=oldMain.length===newMain.length&&oldMain.every((b,i)=>b.exercise===newMain[i].exercise&&b.description===newMain[i].description);
  const oldTransitions=existing.filter(b=>b.exercise==="transition");
  const newTransitions=next.filter(b=>b.exercise==="transition");
  const edited=existing.some(b=>b.distanceSource==="user_entered"||b.durationSource==="user_entered"||b.actualReps!=null||b.exercise!=="run"&&b.actualDistanceMeters!=null);
  if(edited&&(!same||oldTransitions.length!==newTransitions.length&&oldTransitions.some(b=>b.durationSource==="user_entered"))){message.textContent="De nieuwe volgorde wijkt af. Ingevulde gegevens blijven behouden; pas onderdelen handmatig aan.";return;}
  let i=0;
  render(next.map(b=>{
   if(b.exercise==="transition"){const old=oldTransitions.find(x=>x.sourceLapIndex===b.sourceLapIndex);return old?.durationSource==="user_entered"?{...b,actualDurationSeconds:old.actualDurationSeconds,durationSource:old.durationSource}:b;}
   const old=same?oldMain[i]:null;i++;
   if(!old)return b;
   return {...b,label:old.label||b.label,actualReps:old.actualReps,
    ...(old.exercise!=="run"&&old.actualDistanceMeters!=null||old.distanceSource==="user_entered"?{actualDistanceMeters:old.actualDistanceMeters,distanceSource:"user_entered"}:{}),
    ...(old.durationSource==="user_entered"?{actualDurationSeconds:old.actualDurationSeconds,durationSource:"user_entered"}:{})};
  }));
  message.textContent="Laps opnieuw gekoppeld. Controleer en sla op.";
 });
 add.addEventListener("click",()=>render([...capture(),{label:"Onderdeel",exercise:"unknown",review:true}]));
 button.addEventListener("click",async()=>{
  if(!active()||!target.isConnected)return;
  if(rows.some(r=>[r.distance,r.duration,r.reps].some(e=>e&&!e.checkValidity()))){message.textContent="Controleer de ingevoerde getallen.";return;}
  button.disabled=true;message.textContent="Opslaan…";
  try{const result=await save(owner,workout.id,desc.value,capture());if(result.error)throw result.error;if(active()&&target.isConnected)message.textContent="Trainingsstructuur opgeslagen.";}
  catch{if(active()&&target.isConnected)message.textContent="Opslaan niet gelukt. Probeer opnieuw.";}
  finally{if(active()&&target.isConnected)button.disabled=false;}
 });
}

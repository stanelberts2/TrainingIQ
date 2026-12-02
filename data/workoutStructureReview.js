import {isRacePaceWorkout,isCompromisedWorkout,sourceDescription,parseCompromisedDescription,reconstructRacePaceBlocks,targetRepeatDistance} from "./workoutIntent.js";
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
 if(isRacePaceWorkout(workout)){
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
 append(target,"p","Beschrijving is de geplande structuur. Vul zelf werkelijk uitgevoerde waarden in; metingen worden niet verzonnen of overschreven.");
 const desc=append(target,"textarea");desc.rows=5;desc.maxLength=10000;desc.setAttribute("aria-label","Trainingsbeschrijving");desc.value=saved?.description??source.strava_description??sourceDescription(workout);
 const parse=append(target,"button","Lees beschrijving");parse.type="button";parse.className="ghost-button compact-button";
 const box=append(target,"div");box.className="workout-detail-table";
 const add=append(target,"button","Voeg onderdeel toe");add.type="button";add.className="ghost-button compact-button";
 const button=append(target,"button","Sla uitgevoerde blokken op");button.type="button";button.className="primary-button compact-button";button.disabled=Boolean(data?.error);
 const message=append(target,"p");message.setAttribute("role","status");
 let rows=[];
 function capture(){return rows.map(({base,label,distance,duration,reps})=>({...base,label:label.value.slice(0,120),actualDistanceMeters:bounded(distance.value,100000),actualDurationSeconds:bounded(duration.value,86400),actualReps:bounded(reps.value,100000)}));}
 function render(blocks){
  box.replaceChildren();rows=[];
  for(const base of blocks.slice(0,200)){
   const row=append(box,"div");row.className="workout-detail-section";
   const label=append(row,"input");label.value=base.label||"Onderdeel";label.maxLength=120;label.setAttribute("aria-label","Onderdeel");
   append(row,"p",["Voorgeschreven:",base.distanceMeters==null?null:base.distanceMeters+" m",base.durationSeconds==null?null:clock(base.durationSeconds),base.reps==null?null:base.reps+" reps",base.plannedPace?base.plannedPace+"/km":null,base.review?"· controleer de beschrijving":null].filter(Boolean).join(" "));
   const grid=append(row,"div");grid.className="z2-detail-grid";
   const field=(title,value,max)=>{const lab=append(grid,"label",title);const e=append(lab,"input");e.type="number";e.min="0";e.max=String(max);e.step="1";e.value=value??"";return e;};
   rows.push({base,label,distance:field("Uitgevoerd (m)",base.actualDistanceMeters,100000),duration:field("Uitgevoerd (s)",base.actualDurationSeconds,86400),reps:field("Uitgevoerd (reps)",base.actualReps,100000)});
  }
 }
 render(Array.isArray(saved?.blocks)?saved.blocks:parseCompromisedDescription(desc.value));
 parse.addEventListener("click",()=>{if(rows.some(r=>r.distance.value||r.duration.value||r.reps.value)){message.textContent="Er zijn ingevulde resultaten. Bewaar eerst je wijzigingen; herlezing kan de volgorde veranderen.";return;}render(parseCompromisedDescription(desc.value));});
 add.addEventListener("click",()=>render([...capture(),{label:"Onderdeel",exercise:"unknown",review:true}]));
 button.addEventListener("click",async()=>{
  if(!active()||!target.isConnected)return;
  if(rows.some(r=>[r.distance,r.duration,r.reps].some(e=>!e.checkValidity()))){message.textContent="Controleer de ingevoerde getallen.";return;}
  button.disabled=true;message.textContent="Opslaan…";
  try{const result=await save(owner,workout.id,desc.value,capture());if(result.error)throw result.error;if(active()&&target.isConnected)message.textContent="Trainingsstructuur opgeslagen.";}
  catch{if(active()&&target.isConnected)message.textContent="Opslaan niet gelukt. Probeer opnieuw.";}
  finally{if(active()&&target.isConnected)button.disabled=false;}
 });
}

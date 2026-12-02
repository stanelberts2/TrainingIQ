import {blankSet,validSet,totals,previousSets,finishable} from "./strengthLogModel.js";
async function client(){return (await import("../lib/supabase.js")).getSupabaseClient();}
export function createStrengthLog(root){
 let owner=null, generation=0, active=null, history=[], busy=false, timerEnd=0;
 const el=(tag,txt)=>{const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;return n;};
 const button=(txt,fn)=>{const b=el("button",txt);b.type="button";b.className="ghost-button";b.disabled=busy;b.onclick=fn;return b;};
 const key=()=> "trainiq-strength-draft:"+owner;
 let status="";
 function local(){try{localStorage.setItem(key(),JSON.stringify(active));return true;}catch{return false;}}
 function change(){status=local()?"Concept op dit apparaat opgeslagen":"Concept niet opgeslagen; houd deze pagina open";paint();}
 async function load(uid){const g=++generation;owner=uid;active=null;history=[];busy=false;timerEnd=0;status="";root.replaceChildren();if(!uid)return;
 try{active=JSON.parse(localStorage.getItem(key())||"null");}catch{}
 busy=true;paint();
 try{const {data,error}=await (await client()).from("strength_live_sessions").select("id,title,started_at,finished_at,exercises").eq("user_id",uid).order("finished_at",{ascending:false}).limit(100);if(error)throw error;if(g!==generation)return;history=data||[];status="";}
 catch(e){if(g!==generation)return;status="Cloudhistorie niet beschikbaar: "+e.message;}
 if(g===generation){busy=false;paint();}}
 async function finish(){if(!active||!finishable(active.exercises)||busy)return;const g=generation;busy=true;paint();const row={...active,user_id:owner,finished_at:active.finished_at||new Date().toISOString()};active.finished_at=row.finished_at;local();
 try{const {error}=await (await client()).from("strength_live_sessions").upsert(row,{onConflict:"id"});if(error)throw error;if(g!==generation)return;history=[row,...history.filter(x=>x.id!==row.id)];active=null;local();status="Training opgeslagen in cloud";timerEnd=0;}
 catch(e){if(g!==generation)return;status="Opslaan mislukt; concept behouden. "+e.message;}
 if(g===generation){busy=false;paint();}}
 function paint(){root.replaceChildren();if(!owner)return;const panel=el("article");panel.className="panel";root.append(panel);panel.append(el("h2","Krachtlogboek"),el("p",status));
 if(!active){const title=el("input");title.placeholder="Full body";title.maxLength=100;panel.append(title,button("Start training",()=>{active={id:crypto.randomUUID(),title:title.value.trim()||"Full body",started_at:new Date().toISOString(),exercises:[]};change();}));}
 else{panel.append(el("h3",active.title));const t=totals(active.exercises);const stats=el("p",t.count+"/"+t.total+" sets · "+t.volume.toLocaleString("nl-NL")+" kg volume");panel.append(stats);
 const timer=el("p");const tick=()=>{timer.textContent=timerEnd>Date.now()?"Rust: "+Math.ceil((timerEnd-Date.now())/1000)+" s":"Rusttimer klaar";};tick();panel.append(timer,button("90 s rust",()=>{timerEnd=Date.now()+90000;tick();}));root._tick=tick;
 const name=el("input");name.placeholder="Oefening toevoegen";name.maxLength=100;panel.append(name,button("Oefening toevoegen",()=>{const n=name.value.trim();if(!n)return;active.exercises.push({name:n,sets:previousSets(history,n)});change();}));
 for(const [ei,e] of active.exercises.entries()){const section=el("section");section.style.marginTop="1rem";section.append(el("h3",e.name),button("Verwijder oefening",()=>{if(confirm("Oefening verwijderen?")){active.exercises.splice(ei,1);change();}}));const table=el("div");table.style.display="grid";table.style.gridTemplateColumns="repeat(2,minmax(0,1fr))";table.style.gap="8px";
 for(const [si,s] of e.sets.entries()){const set=el("div");set.className="summary-card";set.append(el("strong","Set "+(si+1)));for(const [field,label,step,max] of [["kg","kg","0.25",10000],["reps","Reps","1",1000],["rpe","RPE","0.5",10],["rir","RIR","1",100]]){const l=el("label",label);const input=el("input");input.type="number";input.min=field==="reps"?"1":"0";input.max=String(max);input.step=step;input.value=s[field]??"";input.disabled=busy;input.oninput=()=>{s[field]=input.value===""?null:Number(input.value);if(!validSet(s))s.done=false;status=local()?"Concept op dit apparaat opgeslagen":"Concept niet opgeslagen";};input.onchange=()=>{stats.textContent=totals(active.exercises).count+"/"+totals(active.exercises).total+" sets · "+totals(active.exercises).volume+" kg volume";end.disabled=busy||!finishable(active.exercises);};l.append(input);set.append(l);}set.append(button(s.done?"✓ Klaar":"Set afronden",()=>{if(!s.done&&!validSet(s)){status="Vul geldig gewicht en herhalingen in.";paint();return;}s.done=!s.done;if(s.done)timerEnd=Date.now()+90000;change();}),button("Verwijder set",()=>{e.sets.splice(si,1);change();}));table.append(set);}section.append(table,button("Set toevoegen",()=>{const prev=e.sets.at(-1);e.sets.push({...blankSet(),kg:prev?.kg??null,reps:prev?.reps??null});change();}));panel.append(section);}
 const end=button("Training afronden",finish);end.disabled=busy||!finishable(active.exercises);panel.append(end,button("Concept verwijderen",()=>{if(confirm("Concept definitief verwijderen?")){active=null;timerEnd=0;change();}}));}
 panel.append(el("h3","Trainingshistorie"));for(const s of history.slice(0,20)){const d=el("details");d.append(el("summary",s.title+" · "+new Date(s.started_at).toLocaleDateString("nl-NL")));for(const e of s.exercises)d.append(el("p",e.name+": "+e.sets.filter(x=>x.done).map(x=>x.reps+" × "+x.kg+" kg").join(", ")));panel.append(d);}
 }
 setInterval(()=>{if(owner&&active)root._tick?.();},1000);
 return {resetForUser(uid){if(uid!==owner)load(uid);}};
}

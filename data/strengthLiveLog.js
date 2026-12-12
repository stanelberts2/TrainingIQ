import {blankSet,validSet,totals,previousSets,finishable,templateExercises,exerciseProgress,exerciseNames} from "./strengthLogModel.js";
import {draftFingerprint,snapshotDraft,reconcileDraft} from "./strengthDraftSync.js";
import {strengthMuscleVolume,STRENGTH_VOLUME_PERIODS,MUSCLE_HISTORY_LIMIT,strengthMuscleWeeks} from "./strengthMuscleVolume.js";
import {strengthWeeklyVolume} from "./strengthWeeklyVolume.js";
async function client(){return (await import("../lib/supabase.js")).getSupabaseClient();}
export function createStrengthLog(root,{onHistoryChanged}={}){
 let owner=null, generation=0, active=null, history=[], busy=false, timerEnd=0, restSeconds=90, favorites=[], templates=[], garmin=[], progressName="", muscleDays=28;
 const el=(tag,txt)=>{const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;return n;};
 const button=(txt,fn)=>{const b=el("button",txt);b.type="button";b.className="ghost-button";b.disabled=busy;b.onclick=fn;return b;};
 const key=()=> "trainiq-strength-draft:"+owner;
 let status="",sync=null,correction=null;
 const publishHistory=()=>onHistoryChanged?.(owner,history);
 const metaKey=()=>key()+":cloud";
 function readMeta(){try{return JSON.parse(localStorage.getItem(metaKey())||"null");}catch{return null;}}
 function setMeta(revision,draft){try{localStorage.setItem(metaKey(),JSON.stringify({revision,fingerprint:draftFingerprint(draft)}));}catch{}}
 function syncLabel(message){if(!sync)return;sync.message=message;const n=root.querySelector("[data-strength-sync]");if(n)n.textContent=message;}
 function remember(remote){sync.known=true;sync.remote=remote?{revision:remote.revision,draft:snapshotDraft(remote.draft)}:null;setMeta(remote?.revision??null,remote?.draft??null);}
 async function readCloud(){const s=sync;if(!s||s.pending||!owner)return false;if(s.reading)return s.reading;const uid=owner;s.reading=(async()=>{try{const {data,error}=await (await client()).from("strength_active_drafts").select("revision,draft").eq("user_id",uid).maybeSingle();if(sync!==s)return false;if(error)throw error;const current=snapshotDraft(active);const action=reconcileDraft(current,data,readMeta());s.known=true;s.remote=data;s.conflict=action==="conflict";if(s.conflict){syncLabel("Cloud en dit apparaat verschillen. Kies welke versie je wilt behouden.");return false;}if(action==="pull"){active=snapshotDraft(data?.draft??null);local();timerEnd=0;}remember(data);if(action==="push"){syncLabel("Concept wacht op synchronisatie");return true;}syncLabel("Cloudconcept gesynchroniseerd");return true;}catch(e){if(sync===s)syncLabel("Cloudconcept niet bereikbaar; lokaal concept behouden.");return false;}})();try{return await s.reading;}finally{s.reading=null;}}
 async function refreshCloud(){const s=sync;if(!s||busy)return;const before=active,conflict=s.conflict;await readCloud();if(sync!==s||busy)return;if(before!==active||conflict!==s.conflict)paint();if(!s.conflict)scheduleSync();}
 function scheduleSync(){const s=sync;if(!s||s.conflict)return;clearTimeout(s.timer);s.timer=setTimeout(()=>{s.timer=null;if(sync===s)flushDraft().then(ok=>{if(sync===s&&(!ok&&s.conflict))paint();});},500);}
 async function flushDraft(){const s=sync;if(!s||!owner||s.conflict)return false;clearTimeout(s.timer);s.timer=null;if(s.pending){await s.pending;if(sync!==s||s.conflict)return false;}if(s.reading&&!(await s.reading))return false;if(!s.known&&!(await readCloud()))return false;if(sync!==s||s.conflict)return false;const payload=snapshotDraft(active);if(draftFingerprint(payload)===draftFingerprint(s.remote?.draft??null))return true;const uid=owner,old=s.remote?.revision??null,next=crypto.randomUUID();const row={revision:next,draft:payload,updated_at:new Date().toISOString()};s.pending=(async()=>{try{const c=await client();const q=old?c.from("strength_active_drafts").update(row).eq("user_id",uid).eq("revision",old):c.from("strength_active_drafts").insert({...row,user_id:uid});const {data,error}=await q.select("revision,draft").maybeSingle();if(sync!==s)return false;if(error&&error.code!=="23505")throw error;if(!data){s.known=false;syncLabel("Cloudconcept gewijzigd op een ander apparaat.");return false;}remember(data);syncLabel("Cloudconcept gesynchroniseerd");return true;}catch(e){if(sync===s)syncLabel("Synchronisatie mislukt; concept lokaal behouden.");return false;}})();const ok=await s.pending;s.pending=null;if(sync!==s)return false;if(!ok&&!s.known){await readCloud();if(s.conflict)paint();return false;}if(ok&&draftFingerprint(snapshotDraft(active))!==draftFingerprint(s.remote?.draft??null))scheduleSync();return ok;}
 function resolveConflict(useCloud){if(!sync?.conflict)return;if(!confirm(useCloud?"Cloudversie gebruiken? Lokale wijzigingen worden vervangen.":"Lokale versie behouden? De cloudversie wordt vervangen."))return;const remote=sync.remote;if(useCloud){active=snapshotDraft(remote?.draft??null);local();timerEnd=0;}remember(remote);sync.conflict=false;syncLabel(useCloud?"Cloudversie geladen":"Lokale versie wordt gesynchroniseerd");paint();if(!useCloud)scheduleSync();}
 function local(){try{localStorage.setItem(key(),JSON.stringify(active));return true;}catch{return false;}}
 function change(){status=local()?"Concept op dit apparaat opgeslagen":"Concept niet opgeslagen; houd deze pagina open";scheduleSync();paint();}
 async function load(uid){if(sync)clearTimeout(sync.timer);const g=++generation;owner=uid;sync=uid?{known:false,remote:null,conflict:false,pending:null,reading:null,timer:null,message:"Cloudconcept laden…"}:null;active=null;history=[];favorites=[];templates=[];garmin=[];progressName="";muscleDays=28;busy=false;timerEnd=0;restSeconds=90;status="";correction=null;root.replaceChildren();publishHistory();if(!uid)return;
 try{active=JSON.parse(localStorage.getItem(key())||"null");}catch{}
 busy=true;paint();
 try{const {data,error}=await (await client()).from("strength_live_sessions").select("id,title,started_at,finished_at,exercises,garmin_activity_id").eq("user_id",uid).order("finished_at",{ascending:false}).limit(MUSCLE_HISTORY_LIMIT);if(error)throw error;if(g!==generation)return;history=data||[];status="";publishHistory();
 const c=await client();const [prefs,activities]=await Promise.all([c.from("strength_log_preferences").select("favorites,templates").eq("user_id",uid).maybeSingle(),c.from("garmin_activity_summary").select("activity_id,activity_name,start_local,activity_type,duration_seconds,avg_hr,max_hr").eq("user_id",uid).order("start_local",{ascending:false}).limit(150)]);if(g!==generation)return;if(prefs.error)throw prefs.error;favorites=prefs.data?.favorites||[];templates=prefs.data?.templates||[];if(activities.error)throw activities.error;garmin=(activities.data||[]).filter(a=>/strength|weight|kraft|kracht/i.test(a.activity_type||""));}
 catch(e){if(g!==generation)return;status="Cloudhistorie niet beschikbaar: "+e.message;}
 if(g===generation){if(active&&history.some(s=>s.id===active.id)){active=null;local();}await readCloud();if(g===generation){busy=false;paint();if(!sync.conflict)scheduleSync();}}}
 async function finish(){if(!active||!finishable(active.exercises)||busy||sync?.conflict)return;const g=generation,s=sync,session=snapshotDraft(active);busy=true;paint();
 try{if(!(await flushDraft())||sync!==s||!s.remote?.revision)throw Error("Synchroniseer het concept voordat je afrondt.");const {data,error}=await (await client()).rpc("strength_finish_active_draft",{p_expected_revision:s.remote.revision,p_session_id:session.id});if(error)throw error;if(g!==generation)return;if(!data||data.id!==session.id)throw Error("Geen opslagbevestiging");const row={...session,finished_at:data.finished_at,user_id:owner};history=[row,...history.filter(x=>x.id!==row.id)];publishHistory();active=snapshotDraft(data.draft??null);remember({revision:data.revision,draft:data.draft??null});local();status="Training opgeslagen in cloud";timerEnd=0;syncLabel("Cloudconcept gesynchroniseerd");}
 catch(e){if(g!==generation)return;status="Opslaan niet bevestigd. "+e.message;try{const {data:existing,error:lookupError}=await (await client()).from("strength_live_sessions").select("id,title,started_at,finished_at,exercises,garmin_activity_id").eq("user_id",owner).eq("id",session.id).maybeSingle();if(g!==generation)return;if(!lookupError&&existing){history=[existing,...history.filter(x=>x.id!==existing.id)];publishHistory();if(active?.id===existing.id){active=null;local();}status="Training opgeslagen in cloud";}}catch{}await readCloud();if(g===generation&&active&&status!=="Training opgeslagen in cloud")status+=" Lokaal concept behouden.";}
 if(g===generation){busy=false;paint();}}
 async function savePrefs(nextFavorites,nextTemplates){if(busy)return;const g=generation,uid=owner;busy=true;paint();try{const {error}=await (await client()).from("strength_log_preferences").upsert({user_id:uid,favorites:nextFavorites,templates:nextTemplates},{onConflict:"user_id"});if(error)throw error;if(g!==generation)return;favorites=nextFavorites;templates=nextTemplates;status="Voorkeuren opgeslagen";}catch(e){if(g!==generation)return;status="Voorkeuren niet opgeslagen: "+e.message;}if(g===generation){busy=false;paint();}}
 async function linkGarmin(session,id){if(busy)return;const g=generation,uid=owner;busy=true;paint();try{const {error}=await (await client()).from("strength_live_sessions").update({garmin_activity_id:id||null}).eq("id",session.id).eq("user_id",uid).select("id").single();if(error)throw error;if(g!==generation)return;session.garmin_activity_id=id||null;publishHistory();status="Garmin-koppeling opgeslagen";}catch(e){if(g!==generation)return;status="Koppelen mislukt: "+e.message;}if(g===generation){busy=false;paint();}}
 async function deleteSession(session){
  if(!owner||busy||correction||!confirm(`‘${session.title}’ definitief uit je krachtlogboek verwijderen? Een gekoppelde Garmin-activiteit blijft behouden.`))return;
  const g=generation;busy=true;status="Training verwijderen…";paint();
  try{
   const {data,error}=await (await client()).rpc("strength_delete_completed_session",{
    p_session_id:session.id,p_expected_started_at:session.started_at,p_expected_finished_at:session.finished_at,
    p_expected_title:session.title,p_expected_exercises:session.exercises,p_expected_garmin_activity_id:session.garmin_activity_id??null
   });
   if(g!==generation)return;
   if(error?.code==="40001"){
    status="Deze training is gewijzigd of niet meer beschikbaar. Vernieuw de historie voordat je het opnieuw probeert.";
   }else if(error||data!==session.id){
    status=error?.code==="PGRST202"?"Verwijderen is nog niet beschikbaar in de cloud.":"Verwijderen niet bevestigd. Vernieuw de historie en probeer opnieuw.";
   }else{
    history=history.filter(item=>item.id!==session.id);publishHistory();status="Krachttraining verwijderd.";
   }
  }catch{if(g===generation)status="Verwijderen niet bevestigd. Vernieuw de historie en probeer opnieuw.";}
  if(g===generation){busy=false;paint();}
 }
 function beginCorrection(session){
  if(busy||correction)return;
  correction={id:session.id,expectedTitle:session.title,expectedExercises:structuredClone(session.exercises),title:session.title,exercises:structuredClone(session.exercises),conflict:false};
  for(const exercise of correction.exercises)for(const set of exercise.sets){set.rpe??=null;set.rir??=null;}
  correction.initialFingerprint=draftFingerprint(correction.exercises);
  status="";paint();
 }
 async function saveCorrection(){
  const edit=correction,uid=owner,g=generation;
  if(!edit||busy||edit.conflict)return;
  const title=edit.title.trim();
  if(!title||title.length>100||!finishable(edit.exercises)){status="Geef de training een naam en laat minstens één geldige uitgevoerde set staan.";paint();return;}
  if(title===edit.expectedTitle&&draftFingerprint(edit.exercises)===edit.initialFingerprint){correction=null;status="Geen wijzigingen.";paint();return;}
  busy=true;status="Correctie opslaan…";paint();
  try{
   const {data,error}=await (await client()).rpc("strength_correct_completed_session",{
    p_session_id:edit.id,p_expected_title:edit.expectedTitle,p_expected_exercises:edit.expectedExercises,p_title:title,p_exercises:edit.exercises
   });
   if(g!==generation)return;
   if(error?.code==="40001"){
    edit.conflict=true;status="Deze training is op een ander apparaat gewijzigd. Je invoer blijft zichtbaar. Annuleer en vernieuw de historie om de nieuwste versie te laden.";
   }else if(error||data?.id!==edit.id){
    status=error?.code==="PGRST202"?"Correcties zijn nog niet beschikbaar in de cloud.":"Correctie niet bevestigd. Je invoer is behouden; probeer opnieuw.";
   }else{
    history=history.map(item=>item.id===data.id?data:item);publishHistory();correction=null;status="Correctie opgeslagen.";
   }
  }catch{if(g===generation)status="Correctie niet bevestigd. Je invoer is behouden; probeer opnieuw.";}
  if(g===generation){busy=false;paint();}
 }
 function correctionEditor(){
  const edit=correction,section=el("section");
  section.setAttribute("aria-label","Afgeronde training corrigeren");
  section.append(el("h3","Afgeronde training corrigeren"),el("p","Pas de naam of de bestaande sets aan. Datum, Garmin-koppeling en je actieve concept blijven hetzelfde."));
  const titleLabel=el("label","Trainingsnaam");const title=el("input");title.value=edit.title;title.maxLength=100;title.disabled=busy;title.oninput=()=>{edit.title=title.value;};titleLabel.append(title);section.append(titleLabel);
  for(const exercise of edit.exercises){
   section.append(el("h4",exercise.name));
   for(const [index,set] of exercise.sets.entries()){
    const fields=el("fieldset");fields.append(el("legend","Set "+(index+1)));
    for(const [key,name,min,max,step] of [["kg","kg",0,10000,.25],["reps","Herhalingen",1,1000,1],["rpe","RPE",0,10,.5],["rir","RIR",0,100,1]]){
     const label=el("label",name),field=el("input");field.type="number";field.min=min;field.max=max;field.step=step;field.value=set[key]??"";field.disabled=busy;field.oninput=()=>{set[key]=field.value===""?null:Number(field.value);};label.append(field);fields.append(label);
    }
    const label=el("label","Uitgevoerd"),checkbox=el("input");checkbox.type="checkbox";checkbox.checked=Boolean(set.done);checkbox.disabled=busy;checkbox.onchange=()=>{set.done=checkbox.checked;};label.append(checkbox);fields.append(label);section.append(fields);
   }
  }
  const save=button("Correctie opslaan",saveCorrection);save.disabled=busy||edit.conflict;section.append(save,button("Correctie annuleren",()=>{correction=null;status="";paint();}));return section;
 }
 function muscleVolumePanel(){
  const section=el("section");
  section.setAttribute("aria-label","Krachtvolume per spiergroep");
  const volume=strengthMuscleVolume(history,muscleDays);
  const title=el("h3","Krachtvolume per spiergroep");
  const periodLabel=el("label","Periode spiergroepen"),period=el("select");
  for(const days of STRENGTH_VOLUME_PERIODS){const option=el("option",days+" dagen");option.value=String(days);period.append(option);}
  period.value=String(muscleDays);
  period.onchange=()=>{muscleDays=Number(period.value);section.replaceWith(muscleVolumePanel());root.querySelector('[aria-label="Periode spiergroepen"]')?.focus();};
  period.setAttribute("aria-label","Periode spiergroepen");periodLabel.append(period);
  const day=d=>d.split("-").reverse().join("-");
  section.append(title,periodLabel,el("p",day(volume.start)+" t/m "+day(volume.end)),
   el("p",volume.directSets+" van "+volume.savedSets+" uitgevoerde sets ingedeeld · "+volume.sessions+" trainingen"),
   el("p","Volume = aantal uitgevoerde sets, niet kilo's. Elke bekende oefening telt direct voor één hoofddoel. Meewerkende sets staan apart en tel je niet bij het directe volume op."));
  if(volume.groups.length){
   const wrap=el("div"),table=el("table"),head=el("thead"),row=el("tr"),body=el("tbody");
   wrap.className="v2-table-wrap";table.className="v2-table";
   for(const label of ["Spiergroep","Directe sets","Meewerkende sets"]){const th=el("th",label);th.scope="col";row.append(th);}head.append(row);
   for(const group of volume.groups){const tr=el("tr"),th=el("th",group.label);th.scope="row";tr.append(th,el("td",group.direct),el("td",group.secondary));body.append(tr);}
   table.append(head,body);wrap.append(table);section.append(wrap);
  }else if(!volume.savedSets)section.append(el("p","Geen uitgevoerde sets in deze periode."));
  if(volume.unknown.length){
   const details=el("details"),list=el("ul");details.append(el("summary",volume.unknownSets+" sets niet ingedeeld"));
   for(const exercise of volume.unknown)list.append(el("li",exercise.name+" · "+exercise.sets+" sets"));
   details.append(el("p","Deze oefeningen staan niet in de vaste indeling en tellen niet mee per spiergroep."),list);section.append(details);
  }
  if(volume.atHistoryLimit)section.append(el("p","Gebaseerd op maximaal "+MUSCLE_HISTORY_LIMIT+" geladen trainingen. Bij meer trainingen kan de gekozen periode onvolledig zijn."));
  const weeks=strengthMuscleWeeks(history);
  const weekly=el("details"),weekWrap=el("div"),weekTable=el("table"),weekHead=el("thead"),weekRow=el("tr"),weekBody=el("tbody");
  weekly.append(el("summary","Sets per spiergroep per week"),el("p","Directe / meewerkende sets per kalenderweek. De huidige week kan nog onvolledig zijn."));
  weekWrap.className="v2-table-wrap";weekTable.className="v2-table";
  const first=el("th","Spiergroep");first.scope="col";weekRow.append(first);
  for(const w of weeks){const th=el("th",day(w.start)+(w.current?" (deze week)":""));th.scope="col";weekRow.append(th);}
  weekHead.append(weekRow);
  const groupMap=new Map(weeks.flatMap(w=>w.groups.map(g=>[g.id,g.label])));
  for(const [id,label] of [...groupMap].sort((a,b)=>a[1].localeCompare(b[1],"nl"))){
   const tr=el("tr"),th=el("th",label);th.scope="row";tr.append(th);
   for(const w of weeks){const g=w.groups.find(g=>g.id===id);tr.append(el("td",(g?.direct??0)+" / "+(g?.secondary??0)));}
   weekBody.append(tr);
  }
  const unknownRow=el("tr"),unknownHead=el("th","Niet ingedeelde sets");unknownHead.scope="row";unknownRow.append(unknownHead);
  for(const w of weeks)unknownRow.append(el("td",w.unknownSets));weekBody.append(unknownRow);
  weekTable.append(weekHead,weekBody);weekWrap.append(weekTable);weekly.append(weekWrap);
  if(history.length>=MUSCLE_HISTORY_LIMIT)weekly.append(el("p","De geschiedenis is begrensd; ook lege weken kunnen onvolledig zijn."));
  section.append(weekly);
  return section;
 }
 function weeklyVolumePanel(){
  const section=el("section");section.setAttribute("aria-label","Krachtvolume per week");
  section.append(el("h3","Krachtvolume per week"),el("p","Laatste acht kalenderweken (maandag–zondag). Deze week kan nog onvolledig zijn. Volume in kg is het geregistreerde externe gewicht × herhalingen; lichaamsgewicht telt niet mee."));
  const wrap=el("div"),table=el("table"),head=el("thead"),row=el("tr"),body=el("tbody");
  wrap.className="v2-table-wrap";table.className="v2-table";
  for(const label of ["Week vanaf","Trainingen","Sets","Volume (kg)"]){const th=el("th",label);th.scope="col";row.append(th);}head.append(row);
  for(const week of strengthWeeklyVolume(history)){
   const tr=el("tr"),th=el("th",week.start.split("-").reverse().join("-")+(week.current?" (deze week)":""));th.scope="row";
   tr.append(th,el("td",week.sessions),el("td",week.sets),el("td",week.volume.toLocaleString("nl-NL",{maximumFractionDigits:2})));body.append(tr);
  }
  table.append(head,body);wrap.append(table);section.append(wrap);
  if(history.length>=MUSCLE_HISTORY_LIMIT)section.append(el("p","Maximaal "+MUSCLE_HISTORY_LIMIT+" geladen trainingen: ook lege weken kunnen onvolledig zijn."));
  return section;
 }
 function paint(){root.replaceChildren();if(!owner)return;const panel=el("article");panel.className="panel";root.append(panel);panel.append(el("h2","Krachtlogboek"),el("p",status));const cloudStatus=el("p",sync?.message||"");cloudStatus.setAttribute("data-strength-sync","");panel.append(cloudStatus);if(sync?.conflict){panel.append(button("Cloudversie gebruiken",()=>resolveConflict(true)),button("Dit apparaat behouden",()=>resolveConflict(false)));}panel.append(button("Cloudconcept vernieuwen",refreshCloud));
 if(!active){const title=el("input");title.placeholder="Full body";title.maxLength=100;panel.append(title,button("Start training",()=>{active={id:crypto.randomUUID(),title:title.value.trim()||"Full body",started_at:new Date().toISOString(),exercises:[]};change();}));for(const t of templates){panel.append(button("Start "+t.name,()=>{active={id:crypto.randomUUID(),title:t.name,started_at:new Date().toISOString(),exercises:templateExercises(t.exercises)};change();}),button("Verwijder schema "+t.name,()=>{if(confirm("Schema verwijderen?"))savePrefs(favorites,templates.filter(x=>x.id!==t.id));}));}}
 else{panel.append(el("h3",active.title));const t=totals(active.exercises);const stats=el("p",t.count+"/"+t.total+" sets · "+t.volume.toLocaleString("nl-NL")+" kg volume");panel.append(stats);
 const timer=el("p");const tick=()=>{timer.textContent=timerEnd>Date.now()?"Rust: "+Math.ceil((timerEnd-Date.now())/1000)+" s":"Rusttimer klaar";};tick();const rest=el("select");rest.setAttribute("aria-label","Rusttijd");for(const seconds of [30,60,90,120,150,180,240,300]){const opt=el("option",seconds+" s");opt.value=String(seconds);rest.append(opt);}rest.value=String(restSeconds);rest.onchange=()=>{restSeconds=Number(rest.value);};panel.append(timer,rest,button("Start rusttimer",()=>{timerEnd=Date.now()+restSeconds*1000;tick();}));root._tick=tick;
 for(const favorite of favorites){panel.append(button("+ "+favorite,()=>{active.exercises.push({name:favorite,sets:previousSets(history,favorite)});change();}));}const name=el("input");name.placeholder="Oefening toevoegen";name.maxLength=100;name.setAttribute("list","strengthExerciseLibrary");const library=el("datalist");library.id="strengthExerciseLibrary";for(const n of [...new Set(["Barbell squat","Front squat","Deadlift","Romanian deadlift","Single-leg RDL","Leg press","Walking lunge","Bulgarian split squat","Bench press","Incline dumbbell press","Overhead press","Pull-up","Lat pulldown","Barbell row","Cable row","Dumbbell curl","Triceps pushdown","Calf raise","Wall ball","Sled push","Sled pull","Farmer carry",...exerciseNames(history,favorites)])]){const option=el("option");option.value=n;library.append(option);}panel.append(library,name,button("Oefening toevoegen",()=>{const n=name.value.trim();if(!n)return;active.exercises.push({name:n,sets:previousSets(history,n)});change();}));
 for(const [ei,e] of active.exercises.entries()){const section=el("section");section.style.marginTop="1rem";section.append(el("h3",e.name),button(favorites.includes(e.name)?"★ Favoriet verwijderen":"☆ Favoriet",()=>savePrefs(favorites.includes(e.name)?favorites.filter(n=>n!==e.name):[...favorites,e.name],templates)),button("Verwijder oefening",()=>{if(confirm("Oefening verwijderen?")){active.exercises.splice(ei,1);change();}}));const table=el("div");table.style.display="grid";table.style.gridTemplateColumns="repeat(2,minmax(0,1fr))";table.style.gap="8px";
 for(const [si,s] of e.sets.entries()){const set=el("div");set.className="summary-card";set.append(el("strong","Set "+(si+1)));for(const [field,label,step,max] of [["kg","kg","0.25",10000],["reps","Reps","1",1000],["rpe","RPE","0.5",10],["rir","RIR","1",100]]){const l=el("label",label);const input=el("input");input.type="number";input.min=field==="reps"?"1":"0";input.max=String(max);input.step=step;input.value=s[field]??"";input.disabled=busy;input.oninput=()=>{s[field]=input.value===""?null:Number(input.value);if(!validSet(s))s.done=false;status=local()?"Concept op dit apparaat opgeslagen":"Concept niet opgeslagen";scheduleSync();};input.onchange=()=>{stats.textContent=totals(active.exercises).count+"/"+totals(active.exercises).total+" sets · "+totals(active.exercises).volume+" kg volume";end.disabled=busy||sync?.conflict||!finishable(active.exercises);};l.append(input);set.append(l);}set.append(button(s.done?"✓ Klaar":"Set afronden",()=>{if(!s.done&&!validSet(s)){status="Vul geldig gewicht en herhalingen in.";paint();return;}s.done=!s.done;if(s.done)timerEnd=Date.now()+restSeconds*1000;change();}),button("Verwijder set",()=>{e.sets.splice(si,1);change();}));table.append(set);}section.append(table,button("Set toevoegen",()=>{const prev=e.sets.at(-1);e.sets.push({...blankSet(),kg:prev?.kg??null,reps:prev?.reps??null});change();}));panel.append(section);}
 panel.append(button("Opslaan als schema",()=>{if(!active.exercises.length)return;const n=prompt("Naam trainingsschema",active.title);if(n?.trim())savePrefs(favorites,[...templates,{id:crypto.randomUUID(),name:n.trim().slice(0,100),exercises:templateExercises(active.exercises)}]);}));const end=button("Training afronden",finish);end.disabled=busy||sync?.conflict||!finishable(active.exercises);panel.append(end,button("Concept verwijderen",()=>{if(confirm("Concept definitief verwijderen?")){active=null;timerEnd=0;change();}}));}
 if(correction)panel.append(correctionEditor());
 const refreshHistory=button("Historie en Garmin vernieuwen",async()=>{const uid=owner,g=generation;if(!active||local()){await flushDraft();if(!correction&&g===generation)load(uid);}});refreshHistory.disabled=busy||!!correction;panel.append(refreshHistory,el("h3","Trainingshistorie"));for(const s of history.slice(0,20)){const d=el("details");d.append(el("summary",s.title+" · "+new Date(s.started_at).toLocaleDateString("nl-NL")));for(const e of s.exercises)d.append(el("p",e.name+": "+e.sets.filter(x=>x.done).map(x=>x.reps+" × "+x.kg+" kg").join(", ")));const selection=el("select");selection.setAttribute("aria-label","Garmin-activiteit koppelen");const none=el("option","Niet gekoppeld");none.value="";selection.append(none);for(const a of garmin.filter(a=>a.activity_id===s.garmin_activity_id||!history.some(h=>h.id!==s.id&&h.garmin_activity_id===a.activity_id))){const option=el("option",a.start_local.replace("T"," ").slice(0,16)+" · "+a.activity_name+" · "+Math.round(a.duration_seconds/60)+" min");option.value=a.activity_id;selection.append(option);}if(s.garmin_activity_id&&!garmin.some(a=>a.activity_id===s.garmin_activity_id)){const existing=el("option","Huidige koppeling (niet in recente lijst)");existing.value=s.garmin_activity_id;selection.append(existing);}selection.value=s.garmin_activity_id||"";selection.disabled=busy;d.append(selection,button("Garmin-koppeling opslaan",()=>linkGarmin(s,selection.value)));const linked=garmin.find(a=>a.activity_id===s.garmin_activity_id);if(linked)d.append(el("p","Garmin: "+(linked.duration_seconds==null?"—":Math.round(linked.duration_seconds/60)+" min")+" · "+(linked.avg_hr??"—")+" bpm gemiddeld"));const edit=button("Training corrigeren",()=>beginCorrection(s));edit.disabled=busy||!!correction;d.append(edit);d.append(button("Herhaal training",()=>{if(active)return;active={id:crypto.randomUUID(),title:s.title,started_at:new Date().toISOString(),exercises:templateExercises(s.exercises)};change();}));d.append(button("Training verwijderen",()=>deleteSession(s)));panel.append(d);}
 panel.append(muscleVolumePanel(),weeklyVolumePanel());
 panel.append(el("h3","Progressie per oefening"));const names=exerciseNames(history,favorites);if(names.length){const picker=el("select");picker.setAttribute("aria-label","Oefening voor progressie");for(const n of names){const o=el("option",n);o.value=n;picker.append(o);}picker.value=names.includes(progressName)?progressName:names[0];picker.onchange=()=>{progressName=picker.value;paint();};panel.append(picker);const rows=exerciseProgress(history,picker.value);const last=rows.at(-1),prev=rows.at(-2);if(last){const valid1RM=rows.map(r=>r.estimated1RM).filter(v=>v!==null);panel.append(el("p","Record: "+Math.max(...rows.map(r=>r.maxKg))+" kg · geschatte 1RM "+(valid1RM.length?Math.round(Math.max(...valid1RM))+" kg":"—")));panel.append(el("p","Laatste: "+last.maxKg+" kg max · "+last.volume+" kg volume · geschatte 1RM "+(last.estimated1RM===null?"—":Math.round(last.estimated1RM)+" kg")));if(prev)panel.append(el("p","Verschil t.o.v. vorige sessie: "+(last.volume-prev.volume)+" kg volume"));const peak=Math.max(1,...rows.map(x=>x.volume));for(const v of rows.slice(-12)){const label=el("p",new Date(v.date).toLocaleDateString("nl-NL")+" · "+v.volume+" kg");const bar=el("div");bar.style.cssText="height:8px;background:currentColor;opacity:.65;border-radius:4px;width:"+100*v.volume/peak+"%";panel.append(label,bar);}}else panel.append(el("p","Nog geen uitgevoerde sets."));}
 }
 setInterval(()=>{if(owner&&active)root._tick?.();},1000);
 window.addEventListener("focus",()=>{if(owner&&!busy&&!sync?.pending&&!sync?.timer){void refreshCloud();}});
 return {resetForUser(uid){if(uid!==owner)load(uid);}};
}

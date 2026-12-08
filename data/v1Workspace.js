import { localDateKey, daysUntil, plannedComparison, monthGrid, weekMonday, shiftDate, goalProgress, nextWeekCopies, suggestPlanMatches, BACKUP_FORMAT, prepareWorkspaceRestore, planPeriodReview } from "./v1Helpers.js";

const cfg = {
  plans: {table:"planned_sessions", title:"Training plannen", order:"session_date", fields:[
    ["title","Training","text",true],["session_date","Datum","date",true],["sport","Sport","select",true,["running","cycling","strength","hyrox","other"]],["phase","Trainingsfase","select",true,["build","specific","peak","taper","deload","recovery"]],["duration_min","Geplande minuten","number"],["distance_km","Geplande kilometers","number"],["completed_workout_id","Uitgevoerde workout","workout"],["notes","Notitie","textarea"]]},
  goals: {table:"training_goals", title:"Doel toevoegen", order:"due_date", fields:[
    ["title","Doel of wedstrijd","text",true],["sport","Sport","select",true,["hyrox","running","cycling","strength","other"]],["metric_name","Meetwaarde (bijv. wedstrijdtijd)","text",true],["target_value","Doelwaarde","number",true],["target_unit","Eenheid (bijv. seconden)","text"],["baseline_value","Startwaarde","number"],["current_value","Huidige waarde","number"],["due_date","Datum","date"],["status","Status","select",true,["active","achieved","paused","archived"]],["notes","Notitie","textarea"]]},
  records: {table:"personal_records", title:"Persoonlijk record", order:"achieved_at", fields:[
    ["metric_name","Afstand of HYROX-klasse","select",true,["1 km","5 km","10 km","21 km","42 km","42+ km","HYROX Solo Open","HYROX Duo Open","HYROX Solo Pro","HYROX Duo Pro"]],["segment_type","Onderdeel","select",true,["other","run","hyrox","strength","ski_erg","row_erg","sled_push","sled_pull","burpee_broad_jump","sandbag_lunge","farmer_carry","wall_ball"]],["metric_value","Waarde","number",true],["metric_unit","Eenheid","text",true],["achieved_at","Datum","date",true],["notes","Notitie","textarea"]]},
  knowledge: {table:"knowledge_entries",title:"Onderzoek of kennisitem toevoegen",order:"created_at",fields:[
    ["title","Titel","text",true],["category","Categorie","select",true,["duurtraining","kracht","hyrox","voeding","herstel","overig"]],["source_url","Bron (https://)","url"],["published_on","Publicatiedatum","date"],["summary","Samenvatting","textarea",true],["takeaways","Toepassing in training","textarea"],["context_pack","Contextpack / thema","text"]]}
};
const label = {running:"Hardlopen",cycling:"Fietsen",strength:"Kracht",hyrox:"HYROX",other:"Overig",build:"Basis",specific:"Specifiek",peak:"Piek",taper:"Taper",deload:"Deload",recovery:"Herstel",active:"Actief",achieved:"Behaald",paused:"Gepauzeerd",archived:"Gearchiveerd"};
const esc = v => String(v ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function fieldHTML(f,row,workouts) {
  const [name,title,type,required,options] = f;
  const value = row[name] ?? (["session_date","achieved_at"].includes(name) ? localDateKey() : "");
  const req = required ? " required" : "";
  let input;
  if (type === "textarea") input = '<textarea name="'+name+'" rows="3" maxlength="8000"'+req+'>'+esc(value)+'</textarea>';
  else if(type === "select" || type === "workout") {
    const choices = type === "workout" ? [["","Nog niet gekoppeld"],...workouts.map(w=>[w.id,w.date+" · "+w.title])] : options.map(o=>[o,label[o]||o]);
    input = '<select name="'+name+'"'+req+'>'+choices.map(([v,t])=>'<option value="'+esc(v)+'"'+(String(value)===String(v)?" selected":"")+'>'+esc(t)+'</option>').join("")+'</select>';
  } else input = '<input name="'+name+'" type="'+type+'" value="'+esc(value)+'"'+(type==="number"?' min="0" step="any"':'')+(type==="text"?' maxlength="300"':'')+req+'>';
  return '<label>'+esc(title)+input+'</label>';
}

export function createV1Workspace({getWorkouts,getUser}) {
  let tab="plans", rows=[], edit=null, generation=0, busy=false, month=localDateKey().slice(0,7), activeOwner=null, selectedDay="", knowledgeQuery="", knowledgeCategory="";
  function resetForUser(owner){if(owner===activeOwner)return;activeOwner=owner;generation++;rows=[];edit=null;selectedDay="";knowledgeQuery="";knowledgeCategory="";if(root())root().textContent="";status("");}
  const root=()=>document.querySelector("#v1WorkspaceContent");
  const status=msg=>{document.querySelector("#v1WorkspaceStatus").textContent=msg;};
  async function client() {
    const {getSupabaseClient}=await import("../lib/supabase.js");
    const c=getSupabaseClient(); if(!c)throw Error("Geen cloudverbinding.");
    const {data,error}=await c.auth.getUser();
    if(error || !data.user || data.user.id!==getUser()?.id)throw Error("Log opnieuw in.");
    return {c,uid:data.user.id};
  }
  function card(row) {
    let title=row.title||row.metric_name, details="", notes=row.notes||"";
    if(tab==="plans"){
      const cmp=plannedComparison(row,getWorkouts());
      details=[row.session_date,label[row.sport]||row.sport,label[row.phase]||row.phase,row.duration_min==null?"":row.duration_min+" min gepland",row.distance_km==null?"":row.distance_km+" km gepland",cmp.workout?"Uitgevoerd: "+cmp.workout.title:"Nog niet gekoppeld",cmp.minutesDelta==null?"":"Verschil minuten: "+cmp.minutesDelta,cmp.distanceDelta==null?"":"Verschil km: "+cmp.distanceDelta.toFixed(2)].filter(Boolean).join(" · ");
    } else if(tab==="goals"){
      const d=daysUntil(row.due_date);
      details=[row.target_value+" "+row.target_unit,label[row.status],row.due_date,d===null?"":d>=0?d+" dagen te gaan":"Datum verstreken",row.baseline_value==null?"":"Startwaarde "+row.baseline_value,row.current_value==null?"":"Huidig "+row.current_value,goalProgress(row)==null?"":"Voortgang "+goalProgress(row)+"%"].filter(Boolean).join(" · ");
    } else if(tab==="records")details=[row.achieved_at,row.metric_value+" "+row.metric_unit,label[row.segment_type]||row.segment_type].join(" · ");
    else {details=[row.category,row.published_on,row.context_pack].filter(Boolean).join(" · "); notes=[row.summary,row.takeaways].filter(Boolean).join("\n");}
    return '<div class="summary-card"><strong>'+esc(title)+'</strong><span>'+esc(details)+'</span>'+(tab==="knowledge"&&/^https?:\/\//.test(row.source_url||"")?'<a target="_blank" rel="noopener noreferrer" href="'+esc(row.source_url)+'">Bron openen</a>':'')+(notes?'<p style="white-space:pre-wrap">'+esc(notes)+'</p>':'')+'<button type="button" class="ghost-button compact-button" data-v1-edit="'+esc(row.id)+'">Bewerken</button><button type="button" class="ghost-button compact-button" data-v1-delete="'+esc(row.id)+'">Verwijderen</button></div>';
  }
  function paint() {
    if(!root())return;
    const def=cfg[tab], visible=tab==="plans"?rows.filter(r=>selectedDay?r.session_date===selectedDay:r.session_date?.startsWith(month)):tab==="knowledge"?rows.filter(r=>(!knowledgeCategory||r.category===knowledgeCategory)&&(!knowledgeQuery||[r.title,r.summary,r.takeaways,r.context_pack].some(v=>String(v||"").toLowerCase().includes(knowledgeQuery.toLowerCase())))):rows;
    const week=weekMonday(selectedDay||month+"-01"), weekEnd=shiftDate(week,7);
    const weekRows=rows.filter(r=>r.session_date>=week&&r.session_date<weekEnd);
    const calendar=tab==="plans"?'<label>Trainingsmaand<input type="month" id="v1Month" value="'+esc(month)+'"></label><div class="v1-calendar" aria-label="Trainingskalender">'+["Ma","Di","Wo","Do","Vr","Za","Zo"].map(d=>'<span>'+d+'</span>').join("")+monthGrid(month).map(date=>{const n=rows.filter(r=>r.session_date===date).length;return '<button type="button" class="calendar-day'+(date===selectedDay?' is-selected':'')+(date.startsWith(month)?'':' is-muted')+(n?' has-workout':'')+'"'+(date.startsWith(month)?'':' disabled')+' data-v1-day="'+date+'" aria-label="'+date+', '+n+' geplande trainingen" aria-pressed="'+(date===selectedDay)+'">'+Number(date.slice(-2))+(n?'<small>'+n+'</small>':'')+'</button>';}).join("")+'</div><p>'+esc(selectedDay||"Hele maand")+'</p><button class="ghost-button compact-button" type="button" data-v1-all-days>Hele maand</button><p>Week van '+esc(week)+' · '+weekRows.filter(r=>plannedComparison(r,getWorkouts()).workout).length+'/'+weekRows.length+' gekoppeld</p><button class="ghost-button compact-button" type="button" data-v1-copy-week '+(!weekRows.length?'disabled':'')+'>Kopieer deze week naar volgende week</button>':'';
    const reviewHTML=tab==="plans"?[["Weekevaluatie",week,shiftDate(week,6)],["Maandevaluatie",month+"-01",shiftDate(new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),1)).toISOString().slice(0,10),-1)]].map(([title,from,to])=>{
      const r=planPeriodReview(rows,getWorkouts(),from,to);
      const fmt=n=>n===null?"—":Math.round(n*100)/100;
      return '<div class="summary-card"><strong>'+title+' · '+esc(from)+' t/m '+esc(to)+'</strong><span>'+r.linked+'/'+r.due+' verstreken sessies gekoppeld · '+r.unlinked+' nog niet gekoppeld · '+r.future+' toekomstig · '+r.conflicts+' conflicterende/ontbrekende koppelingen</span><span>Gepland tot vandaag: '+fmt(r.plannedMinutes.total)+' min ('+r.plannedMinutes.count+'/'+r.due+') · '+fmt(r.plannedKm.total)+' km ('+r.plannedKm.count+'/'+r.due+')</span><span>Zelfde gekoppelde sessies met beide waarden: '+fmt(r.minutes.planned)+' → '+fmt(r.minutes.actual)+' min ('+r.minutes.count+') · '+fmt(r.km.planned)+' → '+fmt(r.km.actual)+' km ('+r.km.count+')</span><span>'+esc(r.sports.map(s=>(label[s.sport]||s.sport)+': '+s.linked+'/'+s.planned).join(' · '))+'</span><small>Niet gekoppeld betekent niet dat de training gemist is. Geen automatische wijzigingen.</small></div>';
    }).join(""):"";
    const suggestions=tab==="plans"?suggestPlanMatches(rows,getWorkouts()).filter(m=>selectedDay?m.plan.session_date===selectedDay:m.plan.session_date.startsWith(month)):[];
    const suggestedHTML=suggestions.length?'<div class="summary-card"><strong>Automatische koppelvoorstellen ('+suggestions.length+')</strong><span>Alleen eenduidige matches op datum, sport en geplande duur/afstand. Controleer en bevestig zelf.</span>'+suggestions.map(m=>'<div><span>'+esc(m.plan.title)+' → '+esc(m.workout.title)+' · '+esc(m.plan.session_date)+'</span><button type="button" class="ghost-button compact-button" data-v1-match="'+esc(m.plan.id)+'">Koppelen</button></div>').join("")+'</div>':'';
    const knowledgeFilter=tab==="knowledge"?'<label>Zoek in kennis<input id="v1KnowledgeQuery" type="search" value="'+esc(knowledgeQuery)+'"></label><label>Categorie<select id="v1KnowledgeCategory"><option value="">Alle categorieën</option>'+cfg.knowledge.fields.find(f=>f[0]==="category")[4].map(v=>'<option value="'+esc(v)+'"'+(v===knowledgeCategory?' selected':'')+'>'+esc(v)+'</option>').join("")+'</select></label>':'';
    document.querySelectorAll("[data-v1-tab]").forEach(b=>{b.classList.toggle("is-active",b.dataset.v1Tab===tab);b.setAttribute("aria-pressed",String(b.dataset.v1Tab===tab));});
    root().innerHTML=calendar+reviewHTML+suggestedHTML+knowledgeFilter+
      '<div class="detail-list" id="v1EntryList">'+(visible.map(card).join("")||'<p class="empty-state">Nog geen items.</p>')+'</div>'+
      '<h3>'+esc(edit?"Item bewerken":def.title)+'</h3><form id="v1EntryForm" class="workout-form">'+
      def.fields.map(f=>fieldHTML(f,edit||(tab==="plans"&&selectedDay?{session_date:selectedDay}:{}),getWorkouts())).join("")+
      '<button class="primary-button" type="submit">Opslaan</button>'+(edit?'<button type="button" class="ghost-button" data-v1-cancel>Annuleren</button>':'')+'</form>';
  }
  async function allRows(c,uid,table,order="id",ascending=true){
    const result=[];
    for(let start=0;;start+=500){
      let query=c.from(table).select("*").eq("user_id",uid).order(order,{ascending});
      if(order!=="id"&&table!=="workout_logbook_entries")query=query.order("id",{ascending:true});
      const {data,error}=await query.range(start,start+499);
      if(error)throw error;
      result.push(...(data||[]));
      if((data||[]).length<500)return result;
    }
  }
  async function refresh() {
    const token=++generation, current=tab, owner=getUser()?.id;
    rows=[]; edit=null; if(root())root().textContent="Laden…"; status("");
    try {
      const {c,uid}=await client();
      const data=await allRows(c,uid,cfg[current].table,cfg[current].order,current!=="records"&&current!=="knowledge");
      if(token!==generation||owner!==getUser()?.id)return;
      rows=data;paint();return true;
    }catch(error){if(token===generation){root().textContent="";status("Niet beschikbaar: "+error.message);}return false;}
  }
  async function save(form) {
    if(busy)return;
    const current=tab, row=edit, def=cfg[current], payload={};
    for(const [name,,type,required] of def.fields){
      const value=String(new FormData(form).get(name)||"").trim();
      if(required&&!value)throw Error("Vul alle verplichte velden in.");
      if(type==="number"){
        const n=value===""?null:Number(value);
        if(n!==null&&(!Number.isFinite(n)||n<0))throw Error("Ongeldige waarde.");
        payload[name]=n;
      }else if(type==="date"||type==="workout")payload[name]=value||null;
      else payload[name]=value;
    }
    if(current==="knowledge"&&payload.source_url&&!/^https?:\/\//.test(payload.source_url))throw Error("Gebruik een http(s)-bron.");
    if(current==="plans"&&payload.completed_workout_id&&!getWorkouts().some(w=>String(w.id)===payload.completed_workout_id))throw Error("Kies een bestaande workout.");
    busy=true;form.querySelector('button[type="submit"]').disabled=true;
    try{
      const {c,uid}=await client();
      const query=c.from(def.table);
      const result=row?await query.update(payload).eq("id",row.id).eq("user_id",uid).select("id").single():await query.insert({...payload,user_id:uid}).select("id").single();
      if(result.error)throw result.error;
      if(current==="plans"){month=payload.session_date.slice(0,7);if(selectedDay)selectedDay=payload.session_date;}
      if(await refresh())status("Opgeslagen.");
    }finally{busy=false;const b=form.querySelector('button[type="submit"]');if(b)b.disabled=false;}
  }
  async function exportWorkspace(){
    if(busy)return;
    const owner=getUser()?.id;
    busy=true;
    try{
      const {c,uid}=await client();
      const backup={format:"trainingiq-v1-user-export",exportedAt:new Date().toISOString()};
      for(const [key,def] of Object.entries(cfg))backup[key]=await allRows(c,uid,def.table);
      const notes=[];
      for(let start=0;;start+=500){
        const {data,error}=await c.from("workout_logbook_entries").select("workout_id,note,training_type").eq("user_id",uid).order("workout_id").range(start,start+499);
        if(error)throw error;
        notes.push(...(data||[]));if((data||[]).length<500)break;
      }
      backup.logbook=notes;
      if(owner!==getUser()?.id)return;
      const url=URL.createObjectURL(new Blob([JSON.stringify(backup,null,2)],{type:"application/json"}));
      const a=document.createElement("a");a.href=url;a.download="trainingiq-planning-kennis-"+localDateKey()+".json";a.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);status("Export gemaakt.");
    }catch(error){status("Export niet gelukt: "+error.message);}finally{busy=false;}
  }
  async function exportBackup(){
    if(busy)return;
    const owner=getUser()?.id;busy=true;status("Back-up wordt samengesteld…");
    try{
      const {c,uid}=await client();
      const backup={format:BACKUP_FORMAT,ownerId:uid,exportedAt:new Date().toISOString()};
      for(const [key,def] of Object.entries(cfg))backup[key]=await allRows(c,uid,def.table);
      backup.logbook=await allRows(c,uid,"workout_logbook_entries","workout_id");
      backup.workouts=await allRows(c,uid,"workouts");
      // Child tables do not carry user_id. Scope by verified parent IDs and RLS.
      const ids=backup.workouts.map(r=>r.id);
      for(const table of ["workout_laps","workout_segments","activity_streams","detected_intervals"]){
        backup[table]=[];
        for(let i=0;i<ids.length;i+=40){
          const batch=ids.slice(i,i+40);
          for(let offset=0;;offset+=100){
            const {data,error}=await c.from(table).select("*").in("workout_id",batch).order("id").range(offset,offset+99);
            if(error)throw error;
            backup[table].push(...(data||[]));
            if((data||[]).length<100)break;
          }
        }
      }
      if(owner!==getUser()?.id)return;
      const url=URL.createObjectURL(new Blob([JSON.stringify(backup,null,2)],{type:"application/json"}));
      const a=document.createElement("a");a.href=url;a.download="trainingiq-backup-"+localDateKey()+".json";a.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);status("Back-up gedownload (bevat persoonlijke trainingsgegevens).");
    }catch(error){status("Back-up mislukt: "+error.message);}finally{busy=false;}
  }
  async function restoreBackup(file){
    if(busy||!file)return;
    const owner=getUser()?.id;busy=true;
    let inserted=0,skipped=0,failed=0;
    try{
      if(file.size>250*1024*1024)throw Error("Bestand is te groot voor herstel via de browser.");
      const backup=JSON.parse(await file.text());
      const {c,uid}=await client();
      const existing=await allRows(c,uid,"workouts");
      const prepared=prepareWorkspaceRestore(backup,uid,existing.map(r=>r.id));
      const total=Object.values(prepared.rows).reduce((n,r)=>n+r.length,0);
      if(!window.confirm("Ontbrekende planning, doelen, records, kennis en notities herstellen? Maximaal "+total+" items. Bestaande records en workouts blijven ongemoeid."))return;
      skipped=prepared.skippedNotes;
      for(const [key,rows] of Object.entries(prepared.rows)){
        const table=key==="logbook"?"workout_logbook_entries":cfg[key].table;
        for(const row of rows){
          if(owner!==getUser()?.id)throw Error("Account gewijzigd; herstel gestopt.");
          const {error}=await c.from(table).insert(row);
          if(error){if(error.code==="23505")skipped++;else failed++;}else inserted++;
        }
      }
      await refresh();
      status("Herstel: "+inserted+" toegevoegd, "+skipped+" overgeslagen, "+failed+" mislukt. Workouts niet gewijzigd.");
    }catch(error){status("Herstel gestopt: "+error.message+" ("+inserted+" toegevoegd, "+skipped+" overgeslagen, "+failed+" mislukt).");}
    finally{busy=false;}
  }
  function bind(){
    document.querySelector("#v1FullBackup")?.addEventListener("click",exportBackup);
    document.querySelector("#v1RestoreFile")?.addEventListener("change",e=>{const file=e.target.files?.[0];e.target.value="";restoreBackup(file);});
    document.querySelector("#v1ExportWorkspace")?.addEventListener("click",exportWorkspace);
    document.querySelector("#v1Tabs")?.addEventListener("click",e=>{const b=e.target.closest("[data-v1-tab]");if(b&&!busy){tab=b.dataset.v1Tab;refresh();}});
    root()?.addEventListener("submit",async e=>{if(e.target.id!=="v1EntryForm")return;e.preventDefault();try{await save(e.target);}catch(error){status("Niet opgeslagen: "+error.message);}});
    root()?.addEventListener("change",e=>{if(e.target.id==="v1Month"&&e.target.value){month=e.target.value;selectedDay="";edit=null;paint();}if(e.target.id==="v1KnowledgeCategory"){knowledgeCategory=e.target.value;paint();}if(e.target.id==="v1KnowledgeQuery"){knowledgeQuery=e.target.value;paint();}});
    root()?.addEventListener("click",async e=>{
      if(busy)return;
      const matchButton=e.target.closest("[data-v1-match]");
      if(matchButton){
        const match=suggestPlanMatches(rows,getWorkouts()).find(m=>String(m.plan.id)===matchButton.dataset.v1Match);
        if(!match){status("Voorstel is niet meer beschikbaar.");return;}
        busy=true;matchButton.disabled=true;
        try{
          const {c,uid}=await client();
          const {data,error}=await c.from("planned_sessions").update({completed_workout_id:match.workout.id}).eq("id",match.plan.id).eq("user_id",uid).is("completed_workout_id",null).select("id").single();
          if(error||!data)throw error||Error("Training is ondertussen gewijzigd.");
          if(await refresh())status("Training gekoppeld.");
        }catch(error){status("Niet gekoppeld: "+error.message);}finally{busy=false;matchButton.disabled=false;}
        return;
      }
      const day=e.target.closest("[data-v1-day]");
      if(day){selectedDay=day.dataset.v1Day;month=selectedDay.slice(0,7);edit=null;paint();return;}
      if(e.target.closest("[data-v1-all-days]")){selectedDay="";edit=null;paint();return;}
      if(e.target.closest("[data-v1-copy-week]")){
        const copies=nextWeekCopies(rows,selectedDay||month+"-01");
        if(!copies.length){status("Geen nieuwe trainingen om te kopiëren.");return;}
        if(!window.confirm(copies.length+" trainingen naar volgende week kopiëren?"))return;
        busy=true;
        try{const {c,uid}=await client();const {error}=await c.from("planned_sessions").insert(copies.map(r=>({...r,user_id:uid})));if(error)throw error;selectedDay=copies[0].session_date;month=selectedDay.slice(0,7);if(await refresh())status("Trainingsweek gekopieerd.");}
        catch(error){status("Niet gekopieerd: "+error.message);}finally{busy=false;}
        return;
      }
      if(e.target.closest("[data-v1-cancel]")){edit=null;paint();return;}
      const b=e.target.closest("[data-v1-edit]");if(b){edit=rows.find(r=>r.id===b.dataset.v1Edit)||null;paint();return;}
      const d=e.target.closest("[data-v1-delete]");if(!d||!window.confirm("Dit item verwijderen?"))return;
      busy=true;d.disabled=true;
      try{const {c,uid}=await client();const {error}=await c.from(cfg[tab].table).delete().eq("id",d.dataset.v1Delete).eq("user_id",uid).select("id").single();if(error)throw error;if(await refresh())status("Verwijderd.");}
      catch(error){status("Niet verwijderd: "+error.message);}finally{busy=false;d.disabled=false;}
    });
  }
  function openTab(key){if(cfg[key]&&!busy){tab=key;return refresh();}}
  return {bind,refresh,resetForUser,openTab};
}

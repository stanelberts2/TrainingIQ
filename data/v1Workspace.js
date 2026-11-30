import { localDateKey, daysUntil, plannedComparison } from "./v1Helpers.js";

const cfg = {
  plans: {table:"planned_sessions", title:"Training plannen", order:"session_date", fields:[
    ["title","Training","text",true],["session_date","Datum","date",true],["sport","Sport","select",true,["running","cycling","strength","hyrox","other"]],["phase","Trainingsfase","select",true,["build","specific","peak","taper","deload","recovery"]],["duration_min","Geplande minuten","number"],["distance_km","Geplande kilometers","number"],["completed_workout_id","Uitgevoerde workout","workout"],["notes","Notitie","textarea"]]},
  goals: {table:"training_goals", title:"Doel toevoegen", order:"due_date", fields:[
    ["title","Doel of wedstrijd","text",true],["sport","Sport","select",true,["hyrox","running","cycling","strength","other"]],["metric_name","Meetwaarde (bijv. wedstrijdtijd)","text",true],["target_value","Doelwaarde","number",true],["target_unit","Eenheid (bijv. seconden)","text"],["baseline_value","Startwaarde","number"],["due_date","Datum","date"],["status","Status","select",true,["active","achieved","paused","archived"]],["notes","Notitie","textarea"]]},
  records: {table:"personal_records", title:"Persoonlijk record", order:"achieved_at", fields:[
    ["metric_name","Record (bijv. halve marathon)","text",true],["segment_type","Onderdeel","select",true,["other","run","hyrox","strength","ski_erg","row_erg","sled_push","sled_pull","burpee_broad_jump","sandbag_lunge","farmer_carry","wall_ball"]],["metric_value","Waarde","number",true],["metric_unit","Eenheid","text",true],["achieved_at","Datum","date",true],["notes","Notitie","textarea"]]},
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
  let tab="plans", rows=[], edit=null, generation=0, busy=false, month=localDateKey().slice(0,7), activeOwner=null;
  function resetForUser(owner){if(owner===activeOwner)return;activeOwner=owner;generation++;rows=[];edit=null;if(root())root().textContent="";status("");}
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
      details=[row.target_value+" "+row.target_unit,label[row.status],row.due_date,d===null?"":d>=0?d+" dagen te gaan":"Datum verstreken",row.baseline_value==null?"":"Startwaarde "+row.baseline_value].filter(Boolean).join(" · ");
    } else if(tab==="records")details=[row.achieved_at,row.metric_value+" "+row.metric_unit,label[row.segment_type]||row.segment_type].join(" · ");
    else {details=[row.category,row.published_on,row.context_pack,row.source_url].filter(Boolean).join(" · "); notes=[row.summary,row.takeaways].filter(Boolean).join("\n");}
    return '<div class="summary-card"><strong>'+esc(title)+'</strong><span>'+esc(details)+'</span>'+(notes?'<p style="white-space:pre-wrap">'+esc(notes)+'</p>':'')+'<button type="button" class="ghost-button compact-button" data-v1-edit="'+esc(row.id)+'">Bewerken</button><button type="button" class="ghost-button compact-button" data-v1-delete="'+esc(row.id)+'">Verwijderen</button></div>';
  }
  function paint() {
    if(!root())return;
    const def=cfg[tab], visible=tab==="plans"?rows.filter(r=>r.session_date?.startsWith(month)):rows;
    document.querySelectorAll("[data-v1-tab]").forEach(b=>{b.classList.toggle("is-active",b.dataset.v1Tab===tab);b.setAttribute("aria-pressed",String(b.dataset.v1Tab===tab));});
    root().innerHTML=(tab==="plans"?'<label>Trainingsmaand<input type="month" id="v1Month" value="'+esc(month)+'"></label>':'')+
      '<div class="detail-list">'+(visible.map(card).join("")||'<p class="empty-state">Nog geen items.</p>')+'</div>'+
      '<h3>'+esc(edit?"Item bewerken":def.title)+'</h3><form id="v1EntryForm" class="workout-form">'+
      def.fields.map(f=>fieldHTML(f,edit||{},getWorkouts())).join("")+
      '<button class="primary-button" type="submit">Opslaan</button>'+(edit?'<button type="button" class="ghost-button" data-v1-cancel>Annuleren</button>':'')+'</form>';
  }
  async function refresh() {
    const token=++generation, current=tab, owner=getUser()?.id;
    rows=[]; edit=null; if(root())root().textContent="Laden…"; status("");
    try {
      const {c,uid}=await client();
      const {data,error}=await c.from(cfg[current].table).select("*").eq("user_id",uid).order(cfg[current].order,{ascending:current!=="records"&&current!=="knowledge"}).limit(1000);
      if(token!==generation||owner!==getUser()?.id)return;
      if(error)throw error;
      rows=data||[];paint();return true;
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
      if(current==="plans")month=payload.session_date.slice(0,7);
      if(await refresh())status("Opgeslagen.");
    }finally{busy=false;const b=form.querySelector('button[type="submit"]');if(b)b.disabled=false;}
  }
  function bind(){
    document.querySelector("#v1Tabs")?.addEventListener("click",e=>{const b=e.target.closest("[data-v1-tab]");if(b&&!busy){tab=b.dataset.v1Tab;refresh();}});
    root()?.addEventListener("submit",async e=>{if(e.target.id!=="v1EntryForm")return;e.preventDefault();try{await save(e.target);}catch(error){status("Niet opgeslagen: "+error.message);}});
    root()?.addEventListener("change",e=>{if(e.target.id==="v1Month"){month=e.target.value;paint();}});
    root()?.addEventListener("click",async e=>{
      if(busy)return;
      if(e.target.closest("[data-v1-cancel]")){edit=null;paint();return;}
      const b=e.target.closest("[data-v1-edit]");if(b){edit=rows.find(r=>r.id===b.dataset.v1Edit)||null;paint();return;}
      const d=e.target.closest("[data-v1-delete]");if(!d||!window.confirm("Dit item verwijderen?"))return;
      busy=true;d.disabled=true;
      try{const {c,uid}=await client();const {error}=await c.from(cfg[tab].table).delete().eq("id",d.dataset.v1Delete).eq("user_id",uid).select("id").single();if(error)throw error;if(await refresh())status("Verwijderd.");}
      catch(error){status("Niet verwijderd: "+error.message);}finally{busy=false;d.disabled=false;}
    });
  }
  return {bind,refresh,resetForUser};
}

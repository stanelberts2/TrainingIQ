import {createClient} from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.105.4/+esm";
const PROJECT="https://izbhhunefxtygkswwsjl.supabase.co";
const c=createClient(PROJECT,"sb_publishable_cGWG00suCMcvDO_pdMxuZg_1KG65wYP");
const endpoint=PROJECT+"/functions/v1/trainingiq-mcp/consent";
const el=id=>document.getElementById(id);
const requestId=new URL(location.href).searchParams.get("request_id");
const allowedRedirect=v=>typeof v==="string"&&/^https:\/\/chatgpt\.com\/connector(?:_platform_oauth_redirect|\/oauth\/[a-zA-Z0-9_-]{1,200})\?/.test(v);
let working=false;
function status(value){el("status").textContent=value;}
function show(id,value){el(id).hidden=!value;}
async function call(action){
 const {data,error}=await c.auth.getSession();
 if(error||!data.session?.access_token)throw Error("owner_login_required");
 const r=await fetch(endpoint,{method:"POST",headers:{Authorization:"Bearer "+data.session.access_token,"Content-Type":"application/json"},body:JSON.stringify({action,...(requestId?{request_id:requestId}:{})}),cache:"no-store",redirect:"error",credentials:"omit"});
 const d=await r.json();if(!r.ok)throw Error(d.error??"failed");return d;
}
function failure(e){
 status(e.message==="owner_login_required"?"Log in met je eigen TrainingIQ-account. Rond eventueel je tweestapsverificatie af.":e.message==="expired_request"?"Deze aanvraag is verlopen of al gebruikt. Start de koppeling opnieuw vanuit ChatGPT.":"De beveiligde koppeling kon niet worden gecontroleerd. Probeer opnieuw.");
 show("login",true);show("consent",false);show("manage",false);
}
async function initialize(){
 show("consent",false);show("manage",false);show("login",false);
 try{
  const {data,error}=await c.auth.getUser();if(error||!data.user)throw Error("owner_login_required");
  if(requestId){
   const info=await call("info");el("redirect").textContent="Bestemming: "+info.redirect_uri;el("client").textContent="Client-ID: "+info.client_id;
   status("Er is een aanvraag voor alleen-lezen toegang. Controleer deze en kies zelf.");show("consent",true);
  }else{status("Beheer je TrainingIQ-ChatGPT-koppeling.");show("manage",true);}
 }catch(e){failure(e);}
}
async function decision(action){
 if(working)return;working=true;el("approve").disabled=el("deny").disabled=true;
 try{const d=await call(action);if(!allowedRedirect(d.redirect))throw Error("invalid_redirect");location.replace(d.redirect);}
 catch(e){failure(e);working=false;el("approve").disabled=el("deny").disabled=false;}
}
el("retry").addEventListener("click",initialize);
el("approve").addEventListener("click",()=>decision("approve"));
el("deny").addEventListener("click",()=>decision("deny"));
el("revoke").addEventListener("click",async()=>{
 if(!confirm("Alle TrainingIQ-ChatGPT-toegang intrekken?"))return;el("revoke").disabled=true;
 try{await call("revoke_all");status("Alle bestaande toegang is ingetrokken.");}catch(e){failure(e);}finally{el("revoke").disabled=false;}
});
initialize();

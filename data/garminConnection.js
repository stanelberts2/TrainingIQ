// Read-only Garmin availability probe. No raw health data or credentials in browser.
import {getSupabaseClient} from "../lib/supabase.js";
const names={hrv:"HRV",sleep:"Slaap",bodyBattery:"Body Battery",dailySummary:"Dagoverzicht (o.a. rusthartslag)",vo2max:"VO₂max",heartRateZones:"Hartslagzones"};
const statusLabels={missing_secret:"Garmin-secret ontbreekt in Supabase.",token_rejected:"Garmin heeft de API-sleutel geweigerd.",invalid_token_response:"Garmin gaf geen geldig toegangstoken terug.",network_error:"Geen verbinding met Garmin."};
export function bindGarminConnection(){
 const button=document.querySelector("#garminCheckButton"),status=document.querySelector("#garminStatus"),list=document.querySelector("#garminSources");
 if(!button||!status||!list)return;
 button.addEventListener("click",async()=>{
  button.disabled=true;list.replaceChildren();status.textContent="Garmin-verbinding testen…";
  try{
   const client=getSupabaseClient();
   if(!client)throw Error("Log in bij Supabase.");
   const {data,error}=await client.functions.invoke("garmin-connection-check",{body:{}});
   if(error)throw Error("De beveiligde verbindingscheck is niet beschikbaar.");
   if(data?.status!=="connected"){status.textContent=statusLabels[data?.status]||"Garmin niet verbonden.";return;}
   status.textContent="Garmin-sleutel geaccepteerd. Databronnen gecontroleerd voor "+data.range.startDate+" t/m "+data.range.endDate+".";
   for(const item of data.sources||[]){
    const row=document.createElement("div");row.className="summary-card";
    const title=document.createElement("strong");title.textContent=names[item.name]||item.name;
    const desc=document.createElement("span");desc.textContent=item.state==="data"?"Gegevens beschikbaar"+(item.count===null?"":" · "+item.count+" records"):item.state==="empty"?"Geen gegevens in deze periode":item.state==="unavailable"?"Niet beschikbaar (HTTP "+item.httpStatus+")":"Geen geldig antwoord";
    row.append(title,desc);list.append(row);
   }
  }catch(error){status.textContent=error.message;}finally{button.disabled=false;}
 });
}

// Keep provider outage, throttling and rejected credentials distinct.
export function garminStatusMessage(result) {
 const status=result?.status;
 const code=result?.httpStatus;
 if(status==="token_rejected"){
  if(code===401||code===403)return "Garmin heeft de API-sleutel of toegang geweigerd (HTTP "+code+"). Controleer de koppeling.";
  if(code===429)return "Garmin beperkt tijdelijk het aantal aanvragen (HTTP 429). Probeer later opnieuw.";
  if(Number.isInteger(code)&&code>=500&&code<=599)return "Garmin-tokenservice tijdelijk niet beschikbaar (HTTP "+code+"). De API-sleutel is niet aantoonbaar ongeldig.";
  return "Garmin heeft geen toegangstoken verstrekt"+(Number.isInteger(code)?" (HTTP "+code+")":"")+". Oorzaak onbekend.";
 }
 return ({missing_secret:"Garmin-secret ontbreekt in Supabase.",invalid_token_response:"Garmin gaf geen geldig toegangstoken terug.",network_error:"Geen verbinding met Garmin."})[status]||"Garmin niet verbonden.";
}

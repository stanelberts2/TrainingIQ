// Preview labels only. No mutation of workout records or existing performance analyses.
const numeric=v=>v===null||v===undefined||v===""?null:Number.isFinite(Number(v))?Number(v):null;
export function recognizeSourceWorkout(w,context={}){
 const title=String(w.title??"").toLowerCase().replace(/[_-]/g," ");
 const type=String(w.workout_type??"").toLowerCase().replace(/[_-]/g," ");
 const text=title+" "+type+" "+String(w.description??w.notes??"").toLowerCase(),hr=numeric(w.avg_hr),sport=w.sport||"other";
 const out=(label,confidence,reason)=>({label,confidence,reason});
 if(/\bcompromis(?:s)?(?:e|ed|ing)?\b/.test(text))return out("Compromised running","high","Expliciete naam/type");
 if(sport==="hyrox"||/\bhyrox\b/.test(text)){
  if(/\b(sim|simulation|simulatie|mock)\b/.test(text))return out("HYROX-simulatie","high","Expliciete naam/type");
  if(/\b(wedstrijd|competition|doubles? open|solo open|men open|women open)\b/.test(text)||/\brace\b/.test(text)&&!/\brace\s*pace\b/.test(text))return out("HYROX-wedstrijd","high","Expliciete naam/type");
  return out("HYROX-training","medium","HYROX-naam of sport; stations niet automatisch aangenomen");
 }
 if(sport==="strength")return out("Krachttraining","high","Geregistreerd sporttype");
 if(sport!=="running")return out(sport==="cycling"?"Fietsen":sport,"medium","Geregistreerd sporttype");
 if(/\b(race\s*pace|wedstrijdtempo|rp)\b/.test(text))return out("Race pace","high","Expliciete naam/type");
 if(/\b(threshold|treshold|drempel|over\s*unders?)\b/.test(text))return out("Threshold","high","Expliciete naam/type");
 if(/\b(vo2\s*max|vo2|v02\s*max|v02|norwegian\s*4\s*x\s*4)\b/.test(text))return out("VO2max","high","Expliciete naam/type");

 const long=/\b(long\s*run|lange\s*duurloop)\b/.test(text);
 const easy=long||/\b(z\s*2|zone\s*2|easy|rustige\s*duurloop|aerobic\s*run|easy\s*run)\b/.test(text);
 if(easy){
  const label=long?"Long run":"Easy / Z2";
  if(hr===null||hr<35||hr>230)return out(label,"review","Naam passend; hartslag ontbreekt of is ongeldig");
  const z2=context.runningZone2;
  if(z2&&Number.isFinite(z2.lower)&&Number.isFinite(z2.upper)){
   if(hr>z2.upper||hr<z2.lower)return out(label,"review","Naam passend; gemiddelde HF buiten ingestelde Garmin Z2 ("+z2.lower+"–"+z2.upper+"), geen zonediagnose");
   return out(label,"high","Naam passend; gemiddelde HF binnen ingestelde Garmin Z2");
  }
  if(hr>150)return out(label,"review","Naam passend; gemiddelde HF boven bestaande controlegrens (150), geen zonediagnose");
  return out(label,"high","Naam passend; gemiddelde HF niet boven controlegrens");
 }
 if(/\b(intervals?|intervallen|tempo|fartlek)\b|\b\d+\s*[x×]\s*\d+/.test(text))return out("Interval / tempo","review","Intervalstructuur/naam; intensiteit niet bewezen");
 return out("Hardlopen · niet gespecificeerd","review","Geen expliciete trainingsintentie; hartslag of pace alleen is onvoldoende");
}

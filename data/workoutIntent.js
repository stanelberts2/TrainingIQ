// Explicit intent overrides generic sport labels and split heuristics. Never infer a completed plan from a title.
export function isRacePaceWorkout(w={}){
 const c=w.rawPayload?.reviewContext||{};
 const text=[w.title,w.notes,c.trainingGoal,c.bulkCategory,c.structureText,w.workoutType].join(" ");
 return /\b(?:race[\s_-]*pace|wedstrijdtempo|rp)\b/i.test(text);
}
export function isCompromisedWorkout(w={}){
 return /\bcompromis(?:s)?(?:ed|e|ing)?\b/i.test([w.title,w.workoutType,w.rawPayload?.reviewContext?.trainingGoal].join(" ").replaceAll("_"," "));
}
export function sourceDescription(w={}){
 const raw=w.rawPayload||{};
 const candidates=[raw.strava_activity?.description,raw.raw?.strava_activity?.description,raw.intervalsIcu?.raw?.description,raw.intervals_icu?.raw?.description,w.notes];
 return candidates.find(v=>typeof v==="string"&&v.trim()&&!/^ge[iï]mporteerd uit fit\b/i.test(v.trim()))?.trim()||"";
}
const exercisePatterns=[["sled_push",/\bsled\s*push\b/i,"Sled push"],["sled_pull",/\bsled\s*pull\b/i,"Sled pull"],["burpee_broad_jump",/\b(?:bbj|burpees?(?:\s+broad\s+jumps?)?)\b/i,"Burpee broad jumps"],["lunges",/\b(?:sandbag\s+)?lunges?\b/i,"Lunges"],["wall_ball",/\b(?:wall\s*balls?|wb)\b/i,"Wall balls"],["farmer_carry",/\bfarmer(?:s|'s)?\s*(?:carry|walk)\b/i,"Farmers carry"],["ski_erg",/\bski(?:erg)?\b/i,"SkiErg"],["row_erg",/\brow(?:erg)?\b/i,"RowErg"]];
export function parseCompromisedDescription(description){
 const blocks=[];
 for(const raw of String(description||"").split(/\r?\n|;/).slice(0,200)){
  const line=raw.trim();if(!line)continue;
  const station=exercisePatterns.find(([,p])=>p.test(line)||/\dwb\b/i.test(line)&&p.test("wb"));
  const distance=line.match(/\b(\d+(?:[.,]\d+)?)\s*(km|m)\b/i);
  const duration=line.match(/\b(\d+(?:[.,]\d+)?)\s*(?:min(?:uten?)?\b|['’′])/i);
  const reps=line.match(/\b(\d+)\s*(?:reps?\b|wb\b|wall\s*balls?\b|burpees?\b)/i);
  const pace=line.match(/@\s*(\d{1,2}:\d{2})(?:\d)?(?:\s*\/km)?/);
  const isRun=!station&&(Boolean(distance)||/\b(?:run|hardlopen|lopen)\b/i.test(line))&&!/\b\d+\s*[x×]/i.test(line);
  const complex=/\b\d+\s*[x×]|\+|\b(?:rondes?|rounds?)\b/i.test(line);
  const n=v=>Number(String(v).replace(",","."));
  blocks.push({label:station?.[2]||(isRun?"Hardlopen":"Onbekend"),exercise:station?.[0]||(isRun?"run":"unknown"),description:line,
   distanceMeters:distance&&!complex?n(distance[1])*(distance[2].toLowerCase()==="km"?1000:1):null,
   durationSeconds:duration&&!complex?n(duration[1])*60:null,reps:reps&&!complex?n(reps[1]):null,
   plannedPace:pace?.[1]||null,review:complex||(!station&&!isRun)});
 }
 return blocks;
}
// Reconstruct whole race-pace bouts from measured neighboring splits. Pace band is a
// within-session candidate criterion, not a physiological intensity classifier.
export function reconstructRacePaceBlocks(laps, targetDistance){
 const sorted=[...laps].sort((a,b)=>(a.startOffsetSeconds??0)-(b.startOffsetSeconds??0)||(a.intervalIndex??0)-(b.intervalIndex??0));
 const valid=sorted.filter(l=>Number(l.durationSeconds)>0&&Number(l.distanceMeters)>=0);
 const pace=l=>l.distanceMeters>0?1000*l.durationSeconds/l.distanceMeters:Infinity;
 const fast=valid.filter(l=>l.durationSeconds>=30&&l.distanceMeters>=100&&pace(l)>=120&&pace(l)<=420).map(pace).sort((a,b)=>a-b);
 if(!fast.length)return [];
 const reference=fast[Math.floor((fast.length-1)/3)];
 const blocks=[];let current=[];
 function flush(){
  if(!current.length)return;
  const duration=current.reduce((s,l)=>s+Number(l.durationSeconds),0),distance=current.reduce((s,l)=>s+Number(l.distanceMeters),0);
  const hr=current.filter(l=>Number(l.avgHr)>=35&&Number(l.avgHr)<=230);
  const hrTime=hr.reduce((s,l)=>s+Number(l.durationSeconds),0);
  blocks.push({role:current[0].candidateRole,durationSeconds:duration,distanceMeters:distance,avgHr:hrTime?Math.round(hr.reduce((s,l)=>s+Number(l.avgHr)*Number(l.durationSeconds),0)/hrTime):null,sourceCount:current.length});
  current=[];
 }
 for(const l of valid){
  const p=pace(l);
  const work=p>=120&&p<=reference*1.12&&l.distanceMeters>=30;
  const role=work?"work":"other";
  const prev=current.at(-1),gap=prev?Number(l.startOffsetSeconds)-Number(prev.startOffsetSeconds)-Number(prev.durationSeconds):0;
  if(prev&&(prev.candidateRole!==role||gap>8))flush();
  current.push({...l,candidateRole:role});
  if(role==="work"&&targetDistance>0&&current.reduce((s,x)=>s+Number(x.distanceMeters),0)>=targetDistance*0.98)flush();
 }
 flush();
 const first=blocks.findIndex(b=>b.role==="work"),last=blocks.findLastIndex(b=>b.role==="work");
 return blocks.map((b,i)=>({...b,role:b.role==="work"?"work":first<0?"unknown":i<first?"warmup":i>last?"cooldown":"recovery"}));
}
export function targetRepeatDistance(w={}){
 const match=String(w.title||"").match(/\b\d+\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(km|k|m)\b/i);
 return match?Number(match[1].replace(",","."))*(match[2].toLowerCase()==="m"?1:1000):0;
}

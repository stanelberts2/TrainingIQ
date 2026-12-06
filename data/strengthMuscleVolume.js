import {validSet} from "./strengthLogModel.js";
import {amsterdamDay,shiftDay} from "./v2Helpers.js";

export const STRENGTH_VOLUME_PERIODS=[7,28,90];
export const MUSCLE_HISTORY_LIMIT=100;
const GROUPS={
 quadriceps:"Quadriceps",hamstrings:"Hamstrings",glutes:"Bilspieren",chest:"Borst",
 back:"Rug",shoulders:"Schouders",triceps:"Triceps",biceps:"Biceps",calves:"Kuiten",core:"Buikspieren"
};

// Conservative exact aliases. Direct = chosen main training target in this report,
// not a claim that secondary muscles receive an equal stimulus. Unknown lifts are never guessed.
const EXERCISES=[
 [["barbell squat","back squat","squat","front squat","goblet squat","leg press","walking lunge","walking lunges","bulgarian split squat","split squat","step up","step ups","hack squat"],"quadriceps",["glutes"]],
 [["leg extension"],"quadriceps",[]],
 [["romanian deadlift","rdl","single leg rdl","single leg romanian deadlift","dumbbell rdl"],"hamstrings",["glutes"]],
 [["leg curl","hamstring curl","lying leg curl","seated leg curl","nordic curl","nordic hamstring curl"],"hamstrings",[]],
 [["hip thrust","barbell hip thrust","glute bridge","single leg hip thrust"],"glutes",["hamstrings"]],
 [["bench press","barbell bench press","dumbbell bench press","incline dumbbell press","incline db press","incline bench press","chest press","machine chest press","push up","push up s","push ups","pushup","pushups"],"chest",["triceps","shoulders"]],
 [["pull up","pull up s","pull ups","pullup","pullups","weighted pull up","weighted pull ups","chin up","chin ups","lat pulldown","lat pull down","barbell row","cable row","seated cable row","dumbbell row","chest supported row","single arm dumbbell row","one arm dumbbell row","machine row"],"back",["biceps"]],
 [["overhead press","military press","shoulder press","dumbbell shoulder press"],"shoulders",["triceps"]],
 [["lateral raise","side raise","dumbbell lateral raise","cable lateral raise"],"shoulders",[]],
 [["dumbbell curl","barbell curl","biceps curl","bicep curl","hammer curl"],"biceps",[]],
 [["triceps pushdown","tricep pushdown","triceps extension","tricep extension","overhead triceps extension","skull crusher","skull crushers"],"triceps",[]],
 [["calf raise","calf raises","standing calf raise","seated calf raise"],"calves",[]],
 [["crunch","crunches","cable crunch","sit up","sit ups","hanging knee raise","hanging leg raise","ab wheel rollout"],"core",[]],
];
const key=name=>String(name??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const byExercise=new Map(EXERCISES.flatMap(([names,direct,secondary])=>names.map(name=>[name,{direct,secondary}])));
const localDay=stamp=>{
 if(typeof stamp!=="string"||!stamp)return null;
 if(/^\d{4}-\d{2}-\d{2}$/.test(stamp)){const date=new Date(stamp);return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===stamp?stamp:null;}
 const at=new Date(stamp);
 return Number.isFinite(at.getTime())?amsterdamDay(at):null;
};

export function strengthMuscleVolume(history,days=28,now=new Date()){
 const window=STRENGTH_VOLUME_PERIODS.includes(days)?days:28;
 const end=amsterdamDay(now),start=shiftDay(end,1-window);
 return muscleVolumeForRange(history,start,end);
}
function muscleVolumeForRange(history,start,end){
 const seen=new Set(),unknown=new Map();
 const groups=Object.entries(GROUPS).map(([id,label])=>({id,label,direct:0,secondary:0}));
 const byGroup=new Map(groups.map(group=>[group.id,group]));
 let sessions=0,directSets=0,unknownSets=0;
 for(const session of history.slice(0,MUSCLE_HISTORY_LIMIT)){
  const day=localDay(session?.started_at);
  if(!day||day<start||day>end||!Array.isArray(session.exercises)||seen.has(session.id))continue;
  if(session.id)seen.add(session.id);
  let usable=false;
  for(const exercise of session.exercises){
   if(!Array.isArray(exercise?.sets))continue;
   const count=exercise.sets.filter(set=>set?.done===true&&validSet({...set,rpe:set.rpe??null,rir:set.rir??null})).length;
   if(!count)continue;
   usable=true;
   const name=typeof exercise.name==="string"&&exercise.name.trim()?exercise.name.trim():"Onbenoemde oefening";
   const id=key(name),mapping=byExercise.get(id);
   if(mapping){
    directSets+=count;
    byGroup.get(mapping.direct).direct+=count;
    for(const group of mapping.secondary)byGroup.get(group).secondary+=count;
   }else{
    unknownSets+=count;
    const existing=unknown.get(id);
    unknown.set(id,{name:existing?.name??name,sets:(existing?.sets??0)+count});
   }
  }
  if(usable)sessions++;
 }
 return {
  start,end,sessions,directSets,unknownSets,savedSets:directSets+unknownSets,
  atHistoryLimit:history.length>=MUSCLE_HISTORY_LIMIT,
  groups:groups.filter(g=>g.direct||g.secondary).sort((a,b)=>b.direct-a.direct||b.secondary-a.secondary||a.label.localeCompare(b.label,"nl")),
  unknown:[...unknown.values()].sort((a,b)=>b.sets-a.sets||a.name.localeCompare(b.name,"nl")),
 };
}


export function strengthMuscleWeeks(history,now=new Date(),weeks=8){
 const end=amsterdamDay(now),weekday=new Date(end+"T12:00:00Z").getUTCDay();
 const monday=shiftDay(end,-((weekday+6)%7));
 const count=Number.isInteger(weeks)&&weeks>=1&&weeks<=12?weeks:8;
 return Array.from({length:count},(_,i)=>{
  const start=shiftDay(monday,-7*(count-1-i)),last=shiftDay(start,6);
  return {...muscleVolumeForRange(history,start,last>end?end:last),current:i===count-1};
 });
}

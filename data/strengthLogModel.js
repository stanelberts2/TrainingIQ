export const blankSet=()=>({kg:null,reps:null,rpe:null,rir:null,done:false});
export function validSet(s){return s.kg!==null&&Number.isFinite(s.kg)&&s.kg>=0&&Number.isInteger(s.reps)&&s.reps>0&&(s.rpe===null||(Number.isFinite(s.rpe)&&s.rpe>=0&&s.rpe<=10))&&(s.rir===null||(Number.isInteger(s.rir)&&s.rir>=0));}
export function totals(exercises){const sets=exercises.flatMap(e=>e.sets);const done=sets.filter(s=>s.done&&validSet(s));return {count:done.length,total:sets.length,volume:done.reduce((a,s)=>a+s.kg*s.reps,0)};}
export function previousSets(history,name){const key=name.trim().toLowerCase();for(const session of history){const e=session.exercises.find(e=>e.name.trim().toLowerCase()===key);if(e){const sets=e.sets.filter(s=>s.done&&validSet(s));if(sets.length)return sets.map(s=>({...blankSet(),kg:s.kg,reps:s.reps}));}}return [blankSet()];}
export function finishable(exercises){return totals(exercises).count>0&&exercises.every(e=>e.sets.every(s=>!s.done||validSet(s)));}

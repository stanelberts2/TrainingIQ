import {validSet} from "./strengthLogModel.js";
import {amsterdamDay,shiftDay} from "./v2Helpers.js";

// Calendar weeks (Monday-Sunday); current week is explicitly partial.
export function strengthWeeklyVolume(history,now=new Date(),weeks=8){
 const end=amsterdamDay(now);
 const dayOfWeek=new Date(end+"T12:00:00Z").getUTCDay();
 const monday=shiftDay(end,-((dayOfWeek+6)%7));
 const count=Number.isInteger(weeks)&&weeks>=1&&weeks<=12?weeks:8;
 const rows=Array.from({length:count},(_,i)=>{
  const start=shiftDay(monday,-7*(count-1-i));
  return {start,end:shiftDay(start,6),current:i===count-1,sessions:0,sets:0,volume:0};
 });
 const seen=new Set();
 for(const session of history){
  if(!session||!Array.isArray(session.exercises))continue;
  const raw=session.started_at;
  if(typeof raw!=="string"||!raw)continue;
  const date=new Date(raw);
  if(!Number.isFinite(date.getTime()))continue;
  const day=/^\d{4}-\d{2}-\d{2}$/.test(raw)?date.toISOString().slice(0,10)===raw?raw:null:amsterdamDay(date);
  if(!day||day>end||day<rows[0].start)continue;
  if(session.id&&seen.has(session.id))continue;
  if(session.id)seen.add(session.id);
  const row=rows.find(x=>day>=x.start&&day<=x.end);
  const sets=session.exercises.flatMap(e=>Array.isArray(e?.sets)?e.sets:[]).filter(s=>s?.done===true&&validSet({...s,rpe:s.rpe??null,rir:s.rir??null}));
  if(!sets.length)continue;
  row.sessions++;row.sets+=sets.length;
  row.volume+=sets.reduce((n,s)=>n+s.kg*s.reps,0);
 }
 return rows;
}

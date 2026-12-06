import test from "node:test";
import assert from "node:assert/strict";
import {strengthMuscleVolume,MUSCLE_HISTORY_LIMIT,strengthMuscleWeeks} from "../data/strengthMuscleVolume.js";

const done=(kg=0,reps=8)=>({kg,reps,done:true});
const session=(id,started_at,exercises)=>({id,started_at,exercises:exercises.map(([name,sets])=>({name,sets}))});
const now=new Date("2026-12-06T09:00:00Z");
const get=(result,id)=>result.groups.find(group=>group.id===id);

test("only mapped completed sets count directly; secondary and unknown sets are not double counted",()=>{
 const a=session("a","2026-12-02T10:00:00Z",[
  ["Back squat",[done(100),done(100),{...done(100),done:false}]],
  ["Single-leg RDL",[done(50)]],["Incline DB press",[done(30)]],["Pull-ups",[done()]],
  ["Custom mixed exercise",[done(12),done(12),done(12)]],
  ["Bench press with paused variation",[done(55)]],
  ["Leg extension",[done(50,0)]]
 ]);
 const out=strengthMuscleVolume([a,a],28,now);
 assert.equal(out.sessions,1);
 assert.equal(out.directSets,5);assert.equal(out.unknownSets,4);assert.equal(out.savedSets,9);
 assert.equal(out.groups.reduce((n,g)=>n+g.direct,0),5);
 assert.deepEqual(get(out,"quadriceps"),{id:"quadriceps",label:"Quadriceps",direct:2,secondary:0});
 assert.deepEqual(get(out,"glutes"),{id:"glutes",label:"Bilspieren",direct:0,secondary:3});
 assert.equal(get(out,"chest").direct,1);assert.equal(get(out,"triceps").secondary,1);assert.equal(get(out,"biceps").secondary,1);
 assert.deepEqual(out.unknown,[{name:"Custom mixed exercise",sets:3},{name:"Bench press with paused variation",sets:1}]);
});

test("calendar-day selection uses Amsterdam dates including midnight and both bounds",()=>{
 const sessions=[
  session("old","2026-11-29T22:59:59Z",[["Squat",[done(80)]]]),
  session("open","2026-11-29T23:00:00Z",[["Squat",[done(90)]]]),
  session("today","2026-12-06T22:00:00Z",[["Squat",[done(100)]]]),
  session("future","2026-12-06T23:00:00Z",[["Squat",[done(110)]]]),
  session("invalid","undefined",[["Squat",[done(110)]]]),
 ];
 const recent=strengthMuscleVolume(sessions,7,now);
 assert.equal(recent.start,"2026-11-30");assert.equal(recent.end,"2026-12-06");
 assert.equal(recent.directSets,2);assert.equal(strengthMuscleVolume(sessions,28,now).directSets,3);
});

test("history limit and empty evidence are represented without guessing dates or exercises",()=>{
 const a=Array.from({length:101},(_,i)=>session(i+1,"2026-12-06",[["Leg extension",[done(20)]]]));
 const out=strengthMuscleVolume(a,90,now);
 assert.equal(out.atHistoryLimit,true);assert.equal(out.sessions,MUSCLE_HISTORY_LIMIT);
 assert.equal(get(out,"quadriceps").direct,MUSCLE_HISTORY_LIMIT);assert.equal(get(out,"glutes"),undefined);
 assert.deepEqual(strengthMuscleVolume([],28,now).groups,[]);
});


test("weekly direct and secondary muscle totals remain separate and current week excludes future days",()=>{
 const a=session("a","2026-11-29T22:59:59Z",[["Squat",[done(80)]]]);
 const b=session("b","2026-11-29T23:00:00Z",[["Hack squat",[done(90),done(90)]],["Cable lateral raise",[done(10)]]]);
 const future=session("future","2026-12-07",[["Squat",[done(100)]]]);
 const invalid=session("invalid","2026-11-31",[["Squat",[done(100)]]]);
 const rows=strengthMuscleWeeks([a,b,b,future,invalid],now,2);
 assert.equal(rows[0].start,"2026-11-23");assert.equal(rows[0].directSets,1);
 assert.equal(rows[1].start,"2026-11-30");assert.equal(rows[1].directSets,3);
 assert.equal(get(rows[1],"glutes").secondary,2);assert.equal(get(rows[1],"quadriceps").direct,2);
 assert.equal(get(rows[1],"shoulders").direct,1);assert.equal(rows[1].current,true);
});

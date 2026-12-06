import test from "node:test";
import assert from "node:assert/strict";
import {strengthWeeklyVolume} from "../data/strengthWeeklyVolume.js";
const set=(kg,reps=5,done=true)=>({kg,reps,done});
const session=(id,started_at,sets)=>({id,started_at,exercises:[{sets}]});
const now=new Date("2026-12-06T09:00:00Z");
test("weeks start Monday in Amsterdam and current week is marked",()=>{
 const a=session("a","2026-11-29T22:59:59Z",[set(100)]),b=session("b","2026-11-29T23:00:00Z",[set(100),set(0),set(300,5,false),set(10,0)]);
 const rows=strengthWeeklyVolume([a,b,b],now,2);
 assert.deepEqual(rows,[{start:"2026-11-23",end:"2026-11-29",current:false,sessions:1,sets:1,volume:500},{start:"2026-11-30",end:"2026-12-06",current:true,sessions:1,sets:2,volume:500}]);
});
test("future, invalid and empty sessions do not affect weekly totals",()=>{
 const rows=strengthWeeklyVolume([session("future","2026-12-07",[set(100)]),session("bad","2026-11-31",[set(100)]),session("empty","2026-12-06",[set(100,5,false)])],now,2);
 assert.equal(rows.reduce((n,r)=>n+r.sets,0),0);
});
test("volume includes only logged external load; zero-weight sets still count",()=>{
 const rows=strengthWeeklyVolume([session("a","2026-12-01",[set(0,8),set(40,10)])],now);
 assert.equal(rows.length,8);assert.equal(rows.at(-1).volume,400);assert.equal(rows.at(-1).sets,2);
});

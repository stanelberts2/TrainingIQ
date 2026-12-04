import test from "node:test";import assert from "node:assert/strict";import {recoveryEvidence,measuredLoad,loadWindows,monthlyProgress,cyclingEvidence} from "../data/recoveryLoadEvidence.js";
test("baseline excludes latest date and invalid readings",()=>{const rows=Array.from({length:14},(_,i)=>({calendar_date:"2026-11-"+String(i+10).padStart(2,"0"),hrv_ms:60,resting_hr_bpm:50}));rows.push({calendar_date:"2026-12-01",hrv_ms:100});const a=recoveryEvidence(rows,"2026-12-01");assert.equal(a.baseline,60);assert.equal(a.currentHrv,100);assert.equal(a.baselineN,14);assert.equal(recoveryEvidence(rows.slice(0,3),"2026-12-01").baseline,null);});
test("no missing load treated as zero and duplicate IDs counted once",()=>{const rows=[{id:"a",date:"2026-12-01",intervals_load:30},{id:"a",date:"2026-12-01",intervals_load:30},{id:"b",date:"2026-12-01",intervals_load:null}];assert.deepEqual(measuredLoad(rows),{sessions:2,measured:1,missing:1,observed:30,complete:false});assert.equal(loadWindows(rows,"2026-12-02").weeklyChronic,null);assert.equal(measuredLoad([{id:"a",intervals_load:0}]).observed,0);});
test("cycling does not infer threshold or power and skips missing measurements",()=>{const a=cyclingEvidence([{id:"a",date:"2026-12-01",sport:"cycling",avg_hr:140,duration_min:60,distance_km:30},{id:"b",date:"2026-12-01",sport:"cycling",avg_hr:null,duration_min:60,distance_km:25}],"2026-12-02");assert.equal(a.sessions,2);assert.equal(a.withDistance,1);assert.equal(a.rows[0].speed,30);});
test("monthly report preserves sport and missing data",()=>{const a=monthlyProgress([{id:"a",sport:"running",date:"2026-12-01",duration_min:45,distance_km:10},{id:"b",sport:"strength",date:"2026-12-01",duration_min:60,distance_km:null}],"2026-12-02");assert.equal(a.length,2);assert.equal(a.find(x=>x.sport==="strength").km,null);assert.equal(a[0].observed,null);});

test("duplicate load evidence preserves agreeing values and leaves conflicts unknown",()=>{
 const withLoad={id:"a",date:"2026-12-01",sport:"running",intervals_load:30};
 const missing={...withLoad,intervals_load:" "};
 for(const rows of [[missing,withLoad],[withLoad,missing]]){
  assert.deepEqual(measuredLoad(rows),{sessions:1,measured:1,missing:0,observed:30,complete:true});
  assert.equal(monthlyProgress(rows,"2026-12-02")[0].observed,30);
 }
 const conflict=measuredLoad([withLoad,{...withLoad,intervals_load:35}]);
 assert.deepEqual(conflict,{sessions:1,measured:0,missing:1,observed:null,complete:false});
});

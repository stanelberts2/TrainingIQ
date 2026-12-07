import {cyclingPowerHistory} from "../data/recoveryLoadEvidence.js";
import test from "node:test";import assert from "node:assert/strict";import {recoveryEvidence,measuredLoad,loadWindows,monthlyProgress,cyclingEvidence,recoveryTrainingReview} from "../data/recoveryLoadEvidence.js";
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

test("recovery review anchors to today and keeps missing or conflicting days unknown",()=>{
 const r=[{calendar_date:"2026-12-01",hrv_ms:60,sleep_minutes:420},{calendar_date:"2026-12-01",hrv_ms:70,sleep_minutes:420},{calendar_date:"2026-12-02",hrv_ms:65}];
 const w=[{id:"a",date:"2026-12-01",intervals_load:40},{id:"a",date:"2026-12-01",intervals_load:40},{id:"b",date:"2026-12-01",intervals_load:null}];
 const x=recoveryTrainingReview(r,w,"2026-12-06");
 assert.equal(x.rows.length,14);assert.equal(x.rows.at(-1).date,"2026-12-06");assert.equal(x.rows.at(-1).hrv,null);
 const day=x.rows.find(d=>d.date==="2026-12-01");assert.equal(day.hrv,null);assert.equal(day.sleep,420);assert.equal(day.sessions,2);assert.equal(day.observed,40);assert.equal(day.complete,false);
 assert.equal(x.recent.hrv.count,1);assert.equal(x.deltas.hrv,null);
});
test("complete week comparisons show observed differences without causal inference",()=>{
 const dates=["2026-11-23","2026-11-24","2026-11-25","2026-11-26","2026-11-27","2026-11-28","2026-11-29","2026-11-30","2026-12-01","2026-12-02","2026-12-03","2026-12-04","2026-12-05","2026-12-06"];
 const r=dates.map((calendar_date,i)=>({calendar_date,hrv_ms:i<7?60:65,sleep_minutes:420,resting_hr_bpm:50}));
 const x=recoveryTrainingReview(r,[],"2026-12-06");assert.equal(x.deltas.hrv,5);assert.equal(x.deltas.sleep,0);assert.equal(x.recent.load.observed,null);
});

test("cycling power shows only device-measured summaries and does not infer a trend", () => {
 const measured={id:"trainer",date:"2026-12-06",sport:"cycling",title:"Trainer",
  strava_avg_watts:193,strava_device_watts:true,strava_sport_type:"VirtualRide"};
 const outdoor={...measured,id:"road",strava_avg_watts:210,strava_sport_type:"Ride",strava_trainer:false};
 const result=cyclingPowerHistory([measured,{...measured},outdoor,
  {...measured,id:"estimate",strava_device_watts:false},
  {...measured,id:"unknown",strava_device_watts:"true"},
  {...measured,id:"bad",strava_avg_watts:"250"},
  {...measured,id:"zero",strava_avg_watts:0},
  {...measured,id:"future",date:"2026-12-08"},
  {...measured,id:"old",date:"2026-11-29"},
  {...measured,id:"run",sport:"running"}],"2026-11-30","2026-12-07");
 assert.equal(result.sessions,6);
 assert.equal(result.measured,2);
 assert.deepEqual(result.rows.map(r=>[r.context,r.watts]),[["Indoor",193],["Buiten",210]]);
 assert.deepEqual(cyclingPowerHistory([measured,{...measured,strava_avg_watts:200}],"2026-11-30","2026-12-07"),
  {sessions:1,measured:0,rows:[]});
});

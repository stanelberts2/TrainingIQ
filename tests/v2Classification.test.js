import test from "node:test";
import assert from "node:assert/strict";
import {classifyV2Workout,v2SourceQuality,num} from "../data/v2Helpers.js";
test("recognize hybrid sessions from source titles and types",()=>{
 for(const title of ["HYROX training","Compromised run","Compromise running","Compromissed running"]){
  const row={sport:"strength",title};
  assert.equal(classifyV2Workout(row).sport,"hyrox");assert.equal(row.sport,"strength");
 }
 assert.equal(classifyV2Workout({sport:"running",title:"HYROX city duo open"}).label,"HYROX-wedstrijd");
 assert.equal(classifyV2Workout({sport:"running",title:"HYROX race sim"}).label,"HYROX-simulatie");
});
test("use explicit intent, do not equate every interval or tempo run with threshold",()=>{
 const r=title=>classifyV2Workout({sport:"running",title,avg_hr:145}).label;
 assert.equal(r("5x8 Treshold"),"Threshold");
 assert.equal(r("3x1k RP interval"),"Race pace");
 assert.equal(r("Intervals"),"Interval · intensiteit controleren");
 assert.equal(r("Tempo run"),"Tempo · intensiteit controleren");
 assert.equal(r("Easy longrun"),"Easy/Z2");
 assert.match(classifyV2Workout({sport:"running",title:"Easy run",avg_hr:158}).label,/controleren/);
});
test("flag missing or invalid values without imputing them",()=>{
 const r={sport:"running",title:"Run",duration_min:30,distance_km:0,avg_hr:0};
 const q=v2SourceQuality([r,{sport:"hyrox",duration_min:20,distance_km:0,avg_hr:0}]);
 assert.equal(q.missingRunningDistance.length,1);assert.equal(q.missingRunningHr.length,1);assert.equal(q.missingDuration.length,0);
});

test("explicit workout titles override stale inferred quality types",()=>{
 const classify=(title,workout_type)=>classifyV2Workout({sport:"running",title,workout_type}).label;
 assert.equal(classify("4 × 2 km RP","vo2max"),"Race pace");
 assert.equal(classify("5 × 8 drempel","race_pace"),"Threshold");
 assert.equal(classify("4 × 3 VO₂max","threshold"),"VO2max");
 assert.equal(classify("Interval", "race_pace"),"Race pace");
});
test("blank and coercible objects are not zero measurements",()=>{
 for(const bad of [" ",[],{},null,true])assert.equal(num(bad),null);
 assert.equal(num(0),0);assert.equal(num(" 0 "),0);
});

import test from "node:test";
import assert from "node:assert/strict";
import {recognizeSourceWorkout as classify} from "../data/sourceClassification.js";
test("recognize common Dutch and English training names without changing records",()=>{
 for(const [title,label] of [["Easy Run","Easy / Z2"],["Longrun","Long run"],["4 x 8 treshold","Threshold"],["Norwegian 4x4","VO2max"],["Race pace","Race pace"],["Compromised run","Compromised running"]]){
  const w={sport:"running",title,avg_hr:145};const before=JSON.stringify(w);assert.equal(classify(w).label,label);assert.equal(JSON.stringify(w),before);
 }
 assert.equal(classify({sport:"strength",title:"HYROX sim"}).label,"HYROX-simulatie");
 assert.equal(classify({sport:"hyrox",title:"HYROX race pace"}).label,"HYROX-training");
});
test("heart rate alone is not evidence of Z2 or threshold",()=>{
 assert.equal(classify({sport:"running",title:"Run",avg_hr:144}).confidence,"review");
 assert.equal(classify({sport:"running",title:"Easy run",avg_hr:158}).confidence,"review");
 assert.equal(classify({sport:"running",title:"Easy run",avg_hr:null}).confidence,"review");
 assert.equal(classify({sport:"running",title:"6 x 1000",avg_hr:170}).label,"Interval / tempo");
});

test("preview uses provided sport-specific Garmin range without changing legacy behavior",()=>{
 const w={sport:"running",title:"Easy run",avg_hr:152};
 assert.equal(classify(w).confidence,"review");
 assert.equal(classify(w,{runningZone2:{lower:130,upper:154}}).confidence,"high");
 assert.equal(classify({...w,avg_hr:128},{runningZone2:{lower:130,upper:154}}).confidence,"review");
});

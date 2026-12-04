import test from "node:test";import assert from "node:assert/strict";import {isThresholdFitCandidate,normalizeThresholdFitLaps,attachThresholdFitEvidence} from "../data/thresholdFitEvidence.js";import {getPreferredAnalysisLaps} from "../data/analysisLaps.js";import {detectThresholdEffortBlocksFromLaps} from "../data/thresholdEffortBlocks.js";
const workout={id:"synthetic",sport:"running",title:"Threshold 3 x 8 min",durationMin:27,distanceKm:5.6};
const fit={garmin_laps:Array.from({length:3},(_,i)=>[{lap_index:i*3+1,timer_seconds:260,distance_meters:1000,avg_hr:160},{lap_index:i*3+2,timer_seconds:220,distance_meters:850,avg_hr:165},{lap_index:i*3+3,timer_seconds:60,distance_meters:15,avg_hr:135}]).flat()};
test("matched original FIT laps take priority only for threshold",()=>{const normalized=normalizeThresholdFitLaps(workout,fit);assert.equal(normalized.length,9);const w={...workout,garminThresholdLaps:normalized,intervals:[{durationSeconds:30,distanceMeters:100,rawPayload:{analysisLapSource:"intervals_icu_manual"}}]};assert.equal(getPreferredAnalysisLaps(w).source,"garmin_fit");assert.equal(getPreferredAnalysisLaps({...w,title:"Easy run",workoutType:"z2"}).source,"intervals_icu_manual");assert.equal(detectThresholdEffortBlocksFromLaps(normalized).workBlocks.length,3);});
test("reject incomplete, mismatched and unrelated FIT series",()=>{assert.equal(normalizeThresholdFitLaps({...workout,durationMin:100},fit).length,0);assert.equal(normalizeThresholdFitLaps(workout,{garmin_laps:fit.garmin_laps.slice(1)}).length,0);assert.equal(isThresholdFitCandidate({...workout,title:"HYROX threshold"}),false);});

test("malformed evidence from one workout does not discard other FIT matches",async()=>{
 const rows=[{workout_id:"bad",garmin_laps:[null,...fit.garmin_laps.slice(1)]},{workout_id:"good",garmin_laps:fit.garmin_laps}];
 const query={select:()=>query,eq:()=>query,in:async()=>({data:rows,error:null})};
 const client={auth:{getUser:async()=>({data:{user:{id:"synthetic-user"}}})},from:()=>query};
 const [bad,good]=await attachThresholdFitEvidence(client,[{...workout,id:"bad"},{...workout,id:"good"}]);
 assert.equal(bad.garminThresholdLaps,undefined);
 assert.equal(good.garminThresholdLaps.length,9);
});
test("invalid FIT measurements are not coerced into distance or heart rate",()=>{
 const garmin_laps=fit.garmin_laps.map(x=>({...x}));garmin_laps[0].avg_hr=false;garmin_laps[0].max_hr=350;
 assert.equal(normalizeThresholdFitLaps(workout,{garmin_laps})[0].avgHr,null);
 assert.equal(normalizeThresholdFitLaps(workout,{garmin_laps})[0].maxHr,null);
 garmin_laps[0].distance_meters=" ";
 assert.deepEqual(normalizeThresholdFitLaps(workout,{garmin_laps}),[]);
});

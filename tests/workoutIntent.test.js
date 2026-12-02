import test from "node:test";
import assert from "node:assert/strict";
import {isRacePaceWorkout,isCompromisedWorkout,parseCompromisedDescription,reconstructRacePaceBlocks,sourceDescription} from "../data/workoutIntent.js";
import {getPreferredAnalysisLaps} from "../data/analysisLaps.js";
import {classifyWorkout} from "../data/analysisClassification.js";
import {getWorkoutAnalysisRoute} from "../data/analysisRouting.js";
test("explicit RP is neither VO2 nor a race result, even if the split pattern looks fast",()=>{
 const w={title:"4 x 2 km RP",sport:"running",workoutType:"run",notes:"race pace",durationMin:40,distanceKm:8,avgHr:160,intervals:[]};
 assert.equal(isRacePaceWorkout(w),true);
 assert.equal(classifyWorkout(w).family,"race_pace");
 assert.equal(getWorkoutAnalysisRoute(w).analysisRoute,"race_pace");
 assert.equal(classifyWorkout({...w,title:"VO2max",notes:"",workoutType:"vo2max"}).family,"vo2");
});
test("known legacy provider distance defect is corrected, short valid meters stay meters",()=>{
 const rawPayload={source:"intervals_icu",analysisLapSource:"automatic"};
 const w={rawPayload:{intervalsIcu:{automaticLaps:[{intervalIndex:1,durationSeconds:30,distanceMeters:120000,rawPayload},{intervalIndex:2,durationSeconds:60,distanceMeters:250,rawPayload}]}}};
 assert.deepEqual(getPreferredAnalysisLaps(w).laps.map(l=>l.distanceMeters),[120,250]);
});
test("group adjacent fast splits by measured distance; do not manufacture planned repetitions",()=>{
 const lap=(start,duration,distance,hr)=>({startOffsetSeconds:start,durationSeconds:duration,distanceMeters:distance,avgHr:hr});
 const laps=[lap(0,300,800,130),lap(300,235,1000,158),lap(535,245,1000,166),lap(780,150,180,125),lap(930,239,1000,160),lap(1169,241,1000,168),lap(1410,400,900,138)];
 const blocks=reconstructRacePaceBlocks(laps,2000);
 assert.deepEqual(blocks.map(b=>b.role),["warmup","work","recovery","work","cooldown"]);
 assert.deepEqual(blocks.filter(b=>b.role==="work").map(b=>[b.distanceMeters,b.durationSeconds]),[[2000,480],[2000,480]]);
});
test("compromised description parses stations and leaves executed metrics unfilled",()=>{
 assert.equal(isCompromisedWorkout({title:"Compromissed running"}),true);
 const blocks=parseCompromisedDescription("600m @4:10\n3’ BBJ\n600m\n80wb\n3 x 400m");
 assert.equal(blocks[0].exercise,"run");
 assert.equal(blocks[0].distanceMeters,600);
 assert.equal(blocks[1].exercise,"burpee_broad_jump");
 assert.equal(blocks[1].durationSeconds,180);
 assert.equal(blocks[1].distanceMeters,null);
 assert.equal(blocks[3].reps,80);
 assert.equal(blocks[4].review,true);
 assert.equal(blocks[1].actualDistanceMeters,undefined);
 assert.equal(sourceDescription({notes:"Geimporteerd uit FIT (99 meetpunten)."}),"");
});

import test from "node:test";
import assert from "node:assert/strict";
import {parseCompromisedDescription,alignCompromisedLaps} from "../data/workoutIntent.js";
const laps=times=>times.map((durationSeconds,i)=>({intervalIndex:i+1,durationSeconds,distanceMeters:0,avgHr:140}));
test("align alternating run, transition and station; calculate pace using described distance, not device distance",()=>{
 const blocks=parseCompromisedDescription("600m\n3’ sled push\n600m\n40wb");
 const result=alignCompromisedLaps(blocks,laps([150,12,181,14,144,9,92]),"garmin_fit");
 assert.equal(result.matched,true);
 assert.deepEqual(result.blocks.map(b=>b.exercise),["run","transition","sled_push","transition","run","transition","wall_ball"]);
 assert.equal(result.blocks[0].actualDistanceMeters,600);
 assert.equal(result.blocks[0].actualDurationSeconds*1000/result.blocks[0].actualDistanceMeters,250);
 assert.equal(result.blocks[0].distanceSource,"description_assumed");
 assert.equal(result.blocks[2].actualDurationSeconds,181);
 assert.equal(result.blocks[2].actualDistanceMeters,undefined);
 assert.equal(result.blocks[6].actualReps,undefined);
 assert.equal(result.blocks[5].actualDurationSeconds,9);
});
test("no transitions, or optional transitions when uniquely identified",()=>{
 const b=parseCompromisedDescription("800m\n2’ lunges\n800m");
 assert.equal(alignCompromisedLaps(b,laps([200,120,190])).matched,true);
 const r=alignCompromisedLaps(b,laps([200,10,120,190]));
 assert.equal(r.matched,true);
 assert.deepEqual(r.blocks.map(x=>x.exercise),["run","transition","lunges","run"]);
});
test("wrong count or impossible station times do not fabricate measurements",()=>{
 const b=parseCompromisedDescription("800m\n2’ lunges\n800m");
 for(const times of [[200,120],[200,600,190],[200,100,120,100,190]]){
  const r=alignCompromisedLaps(b,laps(times));
  assert.equal(r.matched,false);
  assert.equal(r.blocks[0].actualDistanceMeters,800);
  assert.equal(r.blocks[0].actualDurationSeconds,undefined);
 }
});
test("ambiguous mappings remain unassigned",()=>{
 const b=parseCompromisedDescription("wall balls\nsled push\nlunges\nbbj");
 const r=alignCompromisedLaps(b,laps([100,30,100,30,100]));
 assert.equal(r.matched,false);
});

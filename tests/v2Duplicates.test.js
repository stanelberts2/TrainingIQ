import test from "node:test";
import assert from "node:assert/strict";
import {exactCrossSourceDuplicates} from "../data/v2Helpers.js";
const a={id:"a",source:"manual",date:"2026-11-17",sport:"running",start_time:"07:22:05",duration_min:67,distance_km:11.34325984375};
const b={...a,id:"b",source:"strava",duration_min:68,distance_km:11.343};
test("near-identical cross-source records count once, with originals preserved",()=>{
 const input=[a,b];const d=exactCrossSourceDuplicates(input);assert.deepEqual(d.rows,[b]);assert.equal(d.pairs[0].secondary,a);assert.equal(input.length,2);
});
test("do not collapse different sources without exact start and metrics",()=>{
 for(const patch of [{start_time:"07:22:06"},{start_time:null},{distance_km:null},{distance_km:11.4},{duration_min:69},{sport:"cycling"},{source:"manual"}]){
  assert.equal(exactCrossSourceDuplicates([a,{...b,...patch}]).rows.length,2);
 }
});
test("multiple candidates and different owners stay separate",()=>{
 assert.equal(exactCrossSourceDuplicates([a,b,{...b,id:"c",source:"garmin"}]).rows.length,3);
 assert.equal(exactCrossSourceDuplicates([{...a,user_id:"one"},{...b,user_id:"two"}]).rows.length,2);
});
test("strength detail stays available on the selected source",()=>{
 const manual={...a,sport:"strength",distance_km:0,workout_segments:[{name:"Squat"}]};
 const strava={...b,sport:"strength",distance_km:0,workout_segments:[]};
 assert.equal(exactCrossSourceDuplicates([manual,strava]).rows[0],manual);
});

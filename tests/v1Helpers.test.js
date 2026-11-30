import test from "node:test";
import assert from "node:assert/strict";
import {filterLogbook,localDateKey,daysUntil,plannedComparison,monthGrid,weekMonday,goalProgress,nextWeekCopies} from "../data/v1Helpers.js";
const workouts=[{id:"1",date:"2026-11-30",title:"Easy Run",workoutType:"z2",durationMin:40,distanceKm:7},{id:"2",date:"2026-11-29",title:"Intervals",workoutType:"threshold",notes:"Test"}];
test("filters intersect and include date boundaries",()=>{assert.deepEqual(filterLogbook(workouts,{type:"z2",from:"2026-11-30",to:"2026-11-30",query:"EASY"}),[workouts[0]]);assert.deepEqual(filterLogbook(workouts,{query:"test"}),[workouts[1]]);assert.equal(filterLogbook(workouts,{from:"2026-12-01"}).length,0)});
test("local calendar and countdown",()=>{assert.equal(localDateKey(new Date(2026,10,30)),"2026-11-30");assert.equal(daysUntil("2026-12-12","2026-11-30"),12);assert.equal(daysUntil(null),null)});
test("planning requires explicit link and preserves missing targets",()=>{assert.equal(plannedComparison({},workouts).workout,null);assert.deepEqual(plannedComparison({completed_workout_id:"1",duration_min:45,distance_km:8},workouts),{workout:workouts[0],minutesDelta:-5,distanceDelta:-1});assert.equal(plannedComparison({completed_workout_id:"1"},workouts).minutesDelta,null)});

test("month and week boundaries",()=>{const days=monthGrid("2026-12");assert.equal(days.length,42);assert.equal(days[0],"2026-11-30");assert.equal(weekMonday("2027-01-01"),"2026-12-28")});
test("goal progress supports decreasing and increasing targets",()=>{assert.equal(goalProgress({baseline_value:60,current_value:58,target_value:56}),50);assert.equal(goalProgress({baseline_value:40,current_value:50,target_value:50}),100);assert.equal(goalProgress({baseline_value:0,target_value:50}),null)});
test("week copies reset completion and avoid identical existing sessions",()=>{const a={title:"Easy run",session_date:"2026-12-01",sport:"running",phase:"build",completed_workout_id:"1"};const c=nextWeekCopies([a],"2026-12-01");assert.equal(c[0].session_date,"2026-12-08");assert.equal(c[0].completed_workout_id,null);assert.equal(nextWeekCopies([a,c[0]],"2026-12-01").length,0)});

import test from "node:test";
import assert from "node:assert/strict";
import {projectStrengthLogbook,filterLogbook,localDateKey,daysUntil,plannedComparison,monthGrid,weekMonday,goalProgress,nextWeekCopies,suggestPlanMatches,BACKUP_FORMAT,prepareWorkspaceRestore,planPeriodReview} from "../data/v1Helpers.js";
const workouts=[{id:"1",date:"2026-11-30",title:"Easy Run",workoutType:"z2",durationMin:40,distanceKm:7},{id:"2",date:"2026-11-29",title:"Intervals",workoutType:"threshold",notes:"Test"}];
test("filters intersect and include date boundaries",()=>{assert.deepEqual(filterLogbook(workouts,{type:"z2",from:"2026-11-30",to:"2026-11-30",query:"EASY"}),[workouts[0]]);assert.deepEqual(filterLogbook(workouts,{query:"test"}),[workouts[1]]);assert.equal(filterLogbook(workouts,{from:"2026-12-01"}).length,0)});
test("local calendar and countdown",()=>{assert.equal(localDateKey(new Date(2026,10,30)),"2026-11-30");assert.equal(daysUntil("2026-12-12","2026-11-30"),12);assert.equal(daysUntil(null),null)});
test("planning requires explicit link and preserves missing targets",()=>{assert.equal(plannedComparison({},workouts).workout,null);assert.deepEqual(plannedComparison({completed_workout_id:"1",duration_min:45,distance_km:8},workouts),{workout:workouts[0],minutesDelta:-5,distanceDelta:-1});assert.equal(plannedComparison({completed_workout_id:"1"},workouts).minutesDelta,null)});

test("month and week boundaries",()=>{const days=monthGrid("2026-12");assert.equal(days.length,42);assert.equal(days[0],"2026-11-30");assert.equal(weekMonday("2027-01-01"),"2026-12-28")});
test("goal progress supports decreasing and increasing targets",()=>{assert.equal(goalProgress({baseline_value:60,current_value:58,target_value:56}),50);assert.equal(goalProgress({baseline_value:40,current_value:50,target_value:50}),100);assert.equal(goalProgress({baseline_value:0,target_value:50}),null)});
test("week copies reset completion and avoid identical existing sessions",()=>{const a={title:"Easy run",session_date:"2026-12-01",sport:"running",phase:"build",completed_workout_id:"1"};const c=nextWeekCopies([a],"2026-12-01");assert.equal(c[0].session_date,"2026-12-08");assert.equal(c[0].completed_workout_id,null);assert.equal(nextWeekCopies([a,c[0]],"2026-12-01").length,0)});

test("matches only unique same day sport and target, never existing or future",()=>{const p={id:"p",session_date:"2026-11-30",sport:"running",duration_min:40,distance_km:7};const a={id:"a",date:p.session_date,sport:"running",durationMin:43,distanceKm:7.2};const b={...a,id:"b",durationMin:90};const match=suggestPlanMatches([p],[a,b],"2026-11-30");assert.equal(match.length,1);assert.equal(match[0].workout.id,"a");assert.equal(suggestPlanMatches([p],[a,{...a,id:"c"}],"2026-11-30").length,0);assert.equal(suggestPlanMatches([p,{...p,id:"q"}],[a],"2026-11-30").length,0);assert.equal(suggestPlanMatches([p,{...p,id:"q",completed_workout_id:"a"}],[a],"2026-11-30").length,0);assert.equal(suggestPlanMatches([p],[a],"2026-11-29").length,0)});

test("backup restore isolates owner, strips unknown fields and ignores missing workout links",()=>{const uid="owner";const id="11111111-1111-1111-1111-111111111111";const b={format:BACKUP_FORMAT,ownerId:uid,plans:[{id,user_id:uid,title:"Run",completed_workout_id:"absent",unexpected:"ignored"}],goals:[],records:[],knowledge:[],logbook:[{workout_id:"absent",note:"N"}]};const x=prepareWorkspaceRestore(b,uid,[]);assert.equal(x.rows.plans[0].completed_workout_id,null);assert.equal(x.rows.plans[0].unexpected,undefined);assert.equal(x.skippedNotes,1);assert.throws(()=>prepareWorkspaceRestore(b,"other",[]));assert.throws(()=>prepareWorkspaceRestore({...b,plans:[{...b.plans[0],user_id:"other"}]},uid,[]));assert.throws(()=>prepareWorkspaceRestore({...b,plans:[b.plans[0],b.plans[0]]},uid,[]));});

test("period review excludes future plans and never counts a workout twice",()=>{
 const a={id:"p",session_date:"2026-12-01",sport:"running",completed_workout_id:"w",duration_min:40,distance_km:8};
 const w={id:"w",date:"2026-12-01",sport:"running",durationMin:42,distanceKm:null};
 const rows=[a,{...a,id:"q",session_date:"2026-12-05",completed_workout_id:null},{...a,id:"future",session_date:"2026-12-07",completed_workout_id:null}];
 const x=planPeriodReview(rows,[w],"2026-12-01","2026-12-31","2026-12-06");
 assert.deepEqual([x.planned,x.due,x.future,x.linked,x.unlinked,x.conflicts],[3,2,1,1,1,0]);
 assert.deepEqual(x.minutes,{count:1,planned:40,actual:42});
 assert.deepEqual(x.km,{count:0,planned:null,actual:null});
 const conflict=planPeriodReview([a,{...a,id:"q"}],[w],"2026-12-01","2026-12-31","2026-12-06");
 assert.equal(conflict.conflicts,2);assert.equal(conflict.linked,0);
 assert.equal(plannedComparison(a,[w]).distanceDelta,null);
});

test("native strength is visible by Amsterdam date without creating an analytical workout", () => {
  const ordinary = {id:"run",date:"2026-12-11",title:"Same title",sport:"running",source:"strava",externalId:"52",load:35};
  const native = {id:"session",title:"Same title",started_at:"2026-12-10T23:10:00Z",finished_at:"2026-12-11T00:00:00Z",garmin_activity_id:"52"};
  const workouts = [ordinary], history = [native, {...native,id:"draft",finished_at:null}];
  const rows = projectStrengthLogbook(workouts,history);
  assert.equal(rows.length,2);
  assert.equal(rows[0],ordinary);
  assert.deepEqual(rows[1],{id:"native-strength:session",date:"2026-12-11",title:"Same title",sport:"strength",workoutType:"strength",strengthSession:native});
  assert.equal(filterLogbook(rows,{type:"strength",from:"2026-12-11"}).length,1);
  assert.equal(workouts.length,1);
  assert.equal(history.length,2);
});

test("explicit unique native/Garmin identity overlays only the existing list row", () => {
  const garmin = {id:"canonical",source:"garmin",externalId:"52",sport:"strength",title:"Garmin strength",load:21,date:"2026-12-11"};
  const native = {id:"session",title:"Sets",started_at:"2026-12-11T08:00:00Z",finished_at:"2026-12-11T08:45:00Z",garmin_activity_id:"52"};
  const merged = projectStrengthLogbook([garmin],[native,native]);
  assert.equal(merged.length,1);
  assert.equal(merged[0].strengthSession,native);
  assert.equal(merged[0].load,21);
  assert.equal(garmin.title,"Garmin strength");
  assert.equal(filterLogbook(merged,{query:"Garmin strength"}).length,1);
  assert.equal(projectStrengthLogbook([garmin],[{...native,id:"canonical",garmin_activity_id:null}]).length,1);
  assert.equal(projectStrengthLogbook([garmin],[native,{...native,id:"second-session"}]).length,3);
  assert.equal(projectStrengthLogbook([garmin,{...garmin,id:"other"}],[native]).length,3);
});

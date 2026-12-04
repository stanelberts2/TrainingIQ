import test from "node:test";import assert from "node:assert/strict";import {blankSet,validSet,totals,previousSets,finishable} from "../data/strengthLogModel.js";
test("only completed valid sets count",()=>{const a={...blankSet(),kg:100,reps:5,done:true};const b={...a,done:false};assert.deepEqual(totals([{sets:[a,b]}]),{count:1,total:2,volume:500});assert.equal(validSet({...a,reps:0}),false);assert.equal(finishable([{sets:[b]}]),false);});
test("previous sets are suggestions, never completed",()=>{const s={...blankSet(),kg:105,reps:5,done:true};assert.deepEqual(previousSets([{exercises:[{name:"Squat",sets:[s]}]}]," squat "),[{...blankSet(),kg:105,reps:5}]);});

import {templateExercises,exerciseProgress,exerciseNames} from "../data/strengthLogModel.js";
test("templates reset completion and effort",()=>{const set={kg:100,reps:5,rpe:9,rir:1,done:true};assert.deepEqual(templateExercises([{name:"Squat",sets:[set]}]),[{name:"Squat",sets:[{kg:100,reps:5,rpe:null,rir:null,done:false}]}]);});
test("progress excludes uncompleted sets and limits 1RM estimates",()=>{const history=[{started_at:"2026-12-01",exercises:[{name:"Squat",sets:[{kg:100,reps:5,done:true,rpe:null,rir:null},{kg:200,reps:5,done:false,rpe:null,rir:null}]}]}];const rows=exerciseProgress(history,"squat");assert.equal(rows[0].volume,500);assert.equal(rows[0].maxKg,100);assert.ok(Math.abs(rows[0].estimated1RM-116.6666667)<0.001);assert.deepEqual(exerciseNames(history,["Bench"]),["Bench","Squat"]);});

test("completed sets respect the form and save limits",()=>{
 const s={...blankSet(),kg:10000,reps:1000,rir:100,done:true};
 assert.equal(validSet(s),true);
 for(const values of [{kg:10001},{reps:1001},{rir:101}])assert.equal(finishable([{sets:[{...s,...values}]}]),false);
});

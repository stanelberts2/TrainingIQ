import test from "node:test";
import assert from "node:assert/strict";
import {stationHistory,STATION_TYPES} from "../data/hyroxStationHistory.js";
const segment=(segmentType,durationSeconds,distanceMeters,weightKg,reps)=>({segmentType,durationSeconds,distanceMeters,weightKg,reps});
const w=(id,date,segments,title="HYROX training",intervals=[])=>({id,date,segments,title,intervals});
const get=(rows,type)=>stationHistory(rows).find(s=>s.type===type);
test("all stations stay separate and exact distance/load is required",()=>{
 const a=w("a","2026-12-01",[segment("sled_push",60,50,100),segment("sled_pull",70,50,100)]);
 const b=w("b","2026-12-02",[segment("sled_push",55,50,100),segment("sled_push",45,25,100)]);
 const c=w("c","2026-11-30",[segment("sled_push",35,50,80)]);
 const x=get([b,a,c,a],"sled_push");
 assert.equal(stationHistory([]).length,STATION_TYPES.length);assert.equal(x.count,4);
 assert.equal(x.previous.seconds,60);assert.equal(x.best.seconds,55);assert.equal(x.comparableSessions,2);
 assert.equal(get([a,b],"sled_pull").count,1);
});
test("no PR comparison without workload, measured erg distance or known race division",()=>{
 const a=w("a","2026-12-01",[segment("ski_erg",100,500),segment("wall_ball",60,null,null,50)],"HYROX race");
 assert.equal(get([a],"ski_erg").latest.distance,null);assert.equal(get([a],"ski_erg").best,null);
 assert.equal(get([a],"wall_ball").best,null);
});
test("measured erg lap evidence and station preference prevent double counting",()=>{
 const lap={exerciseType:"row_erg",durationSeconds:100,rawPayload:{distanceSource:"erg_console",recordedDistanceMeters:500}};
 const a=w("a","2026-12-01",[],"HYROX training",[lap]);
 const b=w("b","2026-12-02",[{...segment("row_erg",90,500),rawPayload:lap.rawPayload}],"HYROX training",[lap]);
 const x=get([a,b],"row_erg");
 assert.equal(x.count,2);assert.equal(x.latest.distance,500);assert.equal(x.previous,null);
});
test("race and training contexts cannot mix; invalid time and recovery laps excluded",()=>{
 const a=w("a","2026-12-01",[segment("burpee_broad_jump",80,80)]);
 const b=w("b","2026-12-02",[segment("burpee_broad_jump",70,80)],"HYROX Men Open Doubles race");
 const c=w("c","2026-12-03",[],"HYROX training",[{exerciseType:"burpee_broad_jump",durationSeconds:30,lapRole:"recovery"}]);
 const x=get([a,b,c],"burpee_broad_jump");
 assert.equal(x.count,2);assert.equal(x.previous,null);assert.equal(x.latest.mode,"race:men:open:doubles");
});

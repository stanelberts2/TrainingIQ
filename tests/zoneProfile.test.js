import test from "node:test";
import assert from "node:assert/strict";
import {zoneRows,zoneForSport,thresholdSettingHistory} from "../data/zoneProfile.js";
test("separate cycling configuration, default fallback only for running",()=>{
 const a={sport:"DEFAULT",zone_floors:[90,120,140,160,180]},b={sport:"CYCLING",zone_floors:[80,100,120,140,160]};
 assert.equal(zoneForSport([a,b],"running"),a);assert.equal(zoneForSport([a,b],"cycling"),b);assert.equal(zoneForSport([a],"cycling"),null);
 assert.deepEqual(zoneRows(a)[1],{zone:2,lower:120,upper:139});assert.equal(zoneRows(a)[4].upper,null);
 assert.deepEqual(zoneRows({zone_floors:[90,120,null,160,180]}),[]);
 assert.deepEqual(zoneRows({zone_floors:[90,120,120,160,180]}),[]);
});

test("threshold settings group observed days without averaging conflicts or missing values",()=>{
 const r=thresholdSettingHistory([
  {sport:"running",date:"2026-11-01",lthr_bpm:170,threshold_pace_sec_km:260},
  {sport:"running",date:"2026-11-01",lthr_bpm:"172",threshold_pace_sec_km:null},
  {sport:"running",date:"2026-11-02",lthr_bpm:172,threshold_pace_sec_km:255},
  {sport:"cycling",date:"2026-11-03",lthr_bpm:160,threshold_pace_sec_km:400}
 ]);
 assert.equal(r.observations,3);assert.equal(r.conflictDays,1);assert.deepEqual(r.days[0].hr,[170,172]);assert.deepEqual(r.days[0].pace,[260]);assert.equal(r.days.length,2);
});

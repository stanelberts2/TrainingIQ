import test from "node:test";
import assert from "node:assert/strict";
import {zoneRows,zoneForSport} from "../data/zoneProfile.js";
test("separate cycling configuration, default fallback only for running",()=>{
 const a={sport:"DEFAULT",zone_floors:[90,120,140,160,180]},b={sport:"CYCLING",zone_floors:[80,100,120,140,160]};
 assert.equal(zoneForSport([a,b],"running"),a);assert.equal(zoneForSport([a,b],"cycling"),b);assert.equal(zoneForSport([a],"cycling"),null);
 assert.deepEqual(zoneRows(a)[1],{zone:2,lower:120,upper:139});assert.equal(zoneRows(a)[4].upper,null);
 assert.deepEqual(zoneRows({zone_floors:[90,120,null,160,180]}),[]);
 assert.deepEqual(zoneRows({zone_floors:[90,120,120,160,180]}),[]);
});

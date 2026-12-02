import test from "node:test";
import assert from "node:assert/strict";
import {normalizeZones,fetchGarminZones} from "../supabase/functions/garmin-recovery-sync/heartRateZones.js";
test("zone configuration preserves explicit threshold HR, not computed thresholds",()=>{
 const z=normalizeZones([{sport:"RUNNING",trainingMethod:"LTHR",lactateThresholdHeartRateUsed:170,maxHeartRateUsed:195,zone1Floor:110,personalField:"not copied"}])[0];
 assert.equal(z.lactate_threshold_hr_used,170);assert.equal(z.max_hr_used,195);assert.deepEqual(z.zone_floors,[110,null,null,null,null]);assert.equal(z.personalField,undefined);
 assert.throws(()=>normalizeZones({error:"forbidden"}));
});
test("zone fetch uses official fixed path and returns empty on failure",async()=>{
 const r=await fetchGarminZones("synthetic-token",async(url,options)=>{assert.ok(url.endsWith("/biometric-service/heartRateZones/v2"));assert.equal(options.redirect,"error");return new Response("",{status:403});});
 assert.deepEqual(r,{status:"unavailable",zones:[],httpStatus:403});
});

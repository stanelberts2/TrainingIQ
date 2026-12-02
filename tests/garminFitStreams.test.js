import {test} from "node:test";
import assert from "node:assert/strict";
import {normalizeFitStreams} from "../supabase/functions/garmin-recovery-sync/fitStreams.js";
import {fetchFitAudit} from "../supabase/functions/garmin-recovery-sync/fitAudit.js";
test("FIT streams preserve irregular sampling and profile units without location",()=>{
 const t=new Date("2025-01-01T10:00:00Z");
 const next=new Date(t.getTime()+3000);
 const r=normalizeFitStreams([{timestamp:next,heartRate:150,enhancedSpeed:4.2,verticalOscillation:75,stanceTime:240,stepLength:1200,cadence:88,fractionalCadence:.5,power:280,positionLat:123,positionLong:456},{timestamp:t,heartRate:0,distance:0,temperature:0}], [{timestamp:t,event:"timer",eventType:"start"},{timestamp:next,event:"timer",eventType:"stopAll"}]);
 assert.equal(r.status,"complete");assert.equal(r.points.length,2);
 assert.deepEqual(r.points[0],{t:0,distance_m:0,temperature_c:0});
 assert.deepEqual(r.points[1],{t:3,hr:150,speed_mps:4.2,cadence_rpm:88,fractional_cadence_rpm:.5,power_w:280,vertical_oscillation_mm:75,ground_contact_ms:240,step_length_mm:1200});
 assert.deepEqual(r.timer_events,[{t:0,type:"start"},{t:3,type:"stopAll"}]);
 assert.equal(r.coverage.hr,1);assert.equal(r.coverage.distance_m,1);
});
test("FIT streams reject oversized arrays and keep missing values missing",()=>{
 assert.throws(()=>normalizeFitStreams(new Array(50001),[]),/too_large/);
 assert.equal(normalizeFitStreams([],[]).status,"no_records");
 assert.deepEqual(normalizeFitStreams([{timestamp:new Date("invalid"),heartRate:150}],[]).points,[]);
});
test("FIT download adds sanitized records, keeps existing lap contract",async()=>{
 const fetcher=async()=>new Response(new Uint8Array([1,2,3]));
 const r=await fetchFitAudit("synthetic-token","123",async()=>({laps:[{totalTimerTime:300,totalDistance:1000}],records:[{timestamp:new Date("2025-01-01T10:00:00Z"),heartRate:145,positionLat:456}],events:[]}),fetcher);
 assert.equal(r.status,"complete");assert.equal(r.laps[0].timer_seconds,300);assert.deepEqual(r.stream.points,[{t:0,hr:145}]);
});

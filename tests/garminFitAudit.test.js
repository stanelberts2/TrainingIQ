import test from "node:test";
import assert from "node:assert/strict";
import {normalizeFitLaps,fetchFitAudit} from "../supabase/functions/garmin-recovery-sync/fitAudit.js";
test("retain only lap measurements and units, not routes or raw data",()=>{
 const l=normalizeFitLaps([{startTime:new Date("2026-01-01T10:00:00Z"),totalTimerTime:300,totalElapsedTime:310,totalDistance:1000,avgHeartRate:145,enhancedAvgSpeed:3.333,positionLat:123}])[0];
 assert.equal(l.timer_seconds,300);assert.equal(l.avg_hr,145);assert.equal(l.max_hr,null);assert.equal(l.avg_speed_mps,3.333);assert.ok(!("positionLat" in l));
 assert.throws(()=>normalizeFitLaps(new Array(1001).fill({})));
});
test("request fixed Garmin endpoint, never return credential",async()=>{
 const r=await fetchFitAudit("synthetic-token","123",async bytes=>{assert.equal(bytes.length,3);return [{totalDistance:100}];},async(url,options)=>{
  assert.equal(url,"https://personal.connectapi.garmin.com/download-service/files/activity/123");
  assert.equal(options.headers.Authorization,"Bearer synthetic-token");return new Response(new Uint8Array([1,2,3]));
 });
 assert.equal(r.status,"complete");assert.equal(r.laps[0].distance_meters,100);assert.ok(!JSON.stringify(r).includes("synthetic-token"));
});
test("invalid FIT, rate limit and oversized response fail safely",async()=>{
 const bad=await fetchFitAudit("token","123",()=>{throw Error("invalid_fit");},async()=>new Response("bad"));
 assert.equal(bad.status,"invalid_fit");
 const limited=await fetchFitAudit("token","123",()=>[],async()=>new Response("",{status:429}));assert.equal(limited.httpStatus,429);
 const big=await fetchFitAudit("token","123",()=>[],async()=>new Response("x",{headers:{"content-length":"999999999"}}));assert.equal(big.status,"too_large");
 await assert.rejects(()=>fetchFitAudit("token","../abc",()=>[]));
});

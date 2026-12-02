import test from "node:test";
import assert from "node:assert/strict";
import {activitySummary,collectActivitySummaries} from "../supabase/functions/garmin-recovery-sync/activityAudit.js";
import {collectRecovery} from "../supabase/functions/garmin-recovery-sync/recoveryCore.js";
const a={activityId:12345,startTimeLocal:"2026-01-15 08:00:00",activityType:{typeKey:"running"},activityName:"Synthetic run",duration:3600,distance:10000,averageHR:145,averageSpeed:2.78,latitude:52};
test("normalize only allowlisted summary fields; no raw payload, routes or inferred HR",()=>{
 const r=activitySummary(a,"2026-01-01","2026-01-31");
 assert.equal(r.distance_meters,10000);assert.equal(r.avg_hr,145);assert.equal(r.activity_type,"running");assert.equal(r.moving_seconds,null);assert.ok(!("latitude" in r));
 assert.equal(activitySummary({...a,startTimeLocal:"2026-02-01 08:00:00"},"2026-01-01","2026-01-31"),null);
 assert.equal(activitySummary({...a,averageHR:0},"2026-01-01","2026-01-31").avg_hr,null);
});
test("bounded read-only activity request with no secret or raw data in returned report",async()=>{
 let stored;
 const r=await collectActivitySummaries("secret","2026-01-01","2026-01-31",async rows=>{stored=rows;},async(url,options)=>{
  assert.match(url,/^https:\/\/personal\.connectapi\.garmin\.com\/activitylist-service\//);
  assert.equal(options.headers.Authorization,"Bearer secret");
  return Response.json([a]);
 });
 assert.equal(r.status,"complete");assert.equal(r.rows,1);assert.equal(stored[0].activity_id,"12345");assert.ok(!JSON.stringify(r).includes("secret"));
});
test("audit failure does not invalidate recovery sync",async()=>{
 let calls=0;
 const r=await collectRecovery("secret","2026-01-01","2026-01-02",async()=>{},async()=>++calls===1?new Response("header.payload.signature"):Response.json([{calendarDate:"2026-01-01"}]),async()=>{throw Error("audit_failed");});
 assert.equal(r.status,"complete");assert.equal(r.activity_audit.status,"failed");
});
test("skip activity request after Garmin rate limit",async()=>{
 let calls=0,audit=0;
 const r=await collectRecovery("secret","2026-01-01","2026-01-02",async()=>{},async()=>++calls===1?new Response("header.payload.signature"):new Response("",{status:429}),async()=>{audit++;});
 assert.equal(audit,0);assert.equal(r.activity_audit.status,"skipped_auth_or_rate_limit");
});

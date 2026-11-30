import test from "node:test";
import assert from "node:assert/strict";
import {dateRange,endpoints,exchangeToken,probeGarmin,GARMIN_BASE} from "../supabase/functions/garmin-connection-check/garminCore.js";
test("range crosses year safely and paths are fixed",()=>{assert.deepEqual(dateRange("2026-01-03"),{startDate:"2025-12-28",endDate:"2026-01-03"});assert.throws(()=>dateRange("2026-02-31"));assert.equal(endpoints("2026-11-30").length,6);});
test("exchange and data probe never expose key, token or raw health payload",async()=>{
 const calls=[];const key="test-secret";const token="header.payload.signature";
 const result=await probeGarmin(key,"2026-11-30",async(url,options)=>{
  calls.push({url,options});assert.ok(url.startsWith(GARMIN_BASE+"/"));assert.equal(options.redirect,"error");
  if(options.method==="POST"){assert.equal(options.headers.Authorization,"ApiKey "+key);return new Response(token);}
  assert.equal(options.headers.Authorization,"Bearer "+token);return Response.json([{privateField:123}]);
 });
 assert.equal(calls.length,7);assert.equal(result.status,"connected");assert.equal(result.sources.length,6);
 const encoded=JSON.stringify(result);assert.ok(!encoded.includes(key)&&!encoded.includes(token)&&!encoded.includes("privateField"));
});
test("missing secret or rejected token fails closed",async()=>{
 assert.equal((await exchangeToken(undefined,()=>{throw Error("must not fetch");})).status,"missing_secret");
 let calls=0;const r=await probeGarmin("test","2026-11-30",async()=>{calls++;return new Response("private",{status:401});});
 assert.equal(calls,1);assert.deepEqual(r,{status:"token_rejected",httpStatus:401,sources:[]});
});
test("rate limit stops subsequent requests",async()=>{
 let calls=0;const r=await probeGarmin("test","2026-11-30",async()=>++calls===1?new Response("header.payload.signature"):new Response("private",{status:429}));
 assert.equal(calls,2);assert.equal(r.sources[0].httpStatus,429);
});

import test from "node:test";
import assert from "node:assert/strict";
import {allowedRedirect,validChallenge,validVerifier,validOpaque,hash,randomToken,redirectWith,validateRegistration,dateWindow,parseDocumentId,pagination,TOOL_DEFS} from "../supabase/functions/trainingiq-mcp/core.js";
import {dispatchMcp,readTool} from "../supabase/functions/trainingiq-mcp/readTools.js";
test("strict ChatGPT redirect allowlist prevents open redirects and credential leaks",()=>{
 const valid="https://chatgpt.com/connector_platform_oauth_redirect";
 assert.equal(allowedRedirect(valid),true);assert.equal(allowedRedirect("https://chatgpt.com/connector/oauth/synthetic-id"),true);
 for(const uri of ["http://chatgpt.com/connector_platform_oauth_redirect","https://chatgpt.com.evil.example/connector_platform_oauth_redirect","https://chatgpt.com@evil.example/connector_platform_oauth_redirect",valid+"?next=https://evil.example",valid+"#fragment","https://chatgpt.com/connector/oauth/../../x"])assert.equal(allowedRedirect(uri),false);
 assert.throws(()=>redirectWith("https://evil.example",{code:"secret"}));
 const u=new URL(redirectWith(valid,{code:"synthetic",state:"a&b"}));assert.equal(u.searchParams.get("state"),"a&b");
 assert.equal(validateRegistration({redirect_uris:[valid],token_endpoint_auth_method:"none"}),valid);
 assert.throws(()=>validateRegistration({redirect_uris:[valid],token_endpoint_auth_method:"client_secret_basic"}));
});
test("PKCE S256 matches RFC 7636 and opaque tokens have 256 random bits",async()=>{
 const verifier="dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
 assert.equal(validVerifier(verifier),true);const challenge=await hash(verifier);
 assert.equal(challenge,"E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");assert.equal(validChallenge(challenge),true);
 const token=randomToken();assert.equal(validOpaque(token),true);assert.notEqual(token,randomToken());assert.notEqual(token,await hash(token));
 assert.equal(validVerifier("too-short"),false);assert.equal(validOpaque("secret"),false);
});
test("date range, IDs and pagination reject malformed inputs",()=>{
 assert.deepEqual(dateWindow("2026-01-01","2026-01-31","2026-12-01"),{from:"2026-01-01",to:"2026-01-31"});
 for(const pair of [["2026-02-30","2026-03-01"],["2026-02-01","2026-01-01"],["2024-01-01","2026-01-01"]])assert.throws(()=>dateWindow(...pair,"2026-12-01"));
 assert.deepEqual(parseDocumentId("workout:synthetic-1"),{kind:"workout",value:"synthetic-1"});
 for(const id of ["garmin:../abc","recovery:2026-02-30","workout:abc/def","user:123"])assert.throws(()=>parseDocumentId(id));
 assert.throws(()=>pagination({limit:101}));assert.throws(()=>pagination({offset:-1}));
});
test("all tools are explicitly read-only; unauthorized calls cannot query data",async()=>{
 assert.ok(TOOL_DEFS.every(t=>t.annotations.readOnlyHint&&!t.annotations.destructiveHint));
 const c={from(){throw Error("must_not_query");}};
 const r=await dispatchMcp(c,null,{jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"list_workouts",arguments:{}}});assert.equal(r.status,401);
 await assert.rejects(()=>readTool(c,null,"list_workouts",{}),/unauthorized/);
 await assert.rejects(()=>readTool(c,"owner","delete_workout",{}),/unknown_tool/);
});
test("workout listing filters owner, duplicate candidates and date bounds; no write operations",async()=>{
 const seen=[];const rows=[{id:"synthetic-1",source:"strava",date:"2026-01-10",title:"Test run"}];
 const query={select(...a){seen.push(["select",...a]);return this;},eq(...a){seen.push(["eq",...a]);return this;},gte(...a){seen.push(["gte",...a]);return this;},lte(...a){seen.push(["lte",...a]);return this;},order(...a){seen.push(["order",...a]);return this;},range(...a){seen.push(["range",...a]);return Promise.resolve({data:rows,error:null});}};
 const c={from(name){seen.push(["from",name]);return query;}};
 const r=await readTool(c,"synthetic-owner","list_workouts",{from:"2026-01-01",to:"2026-01-31"});
 assert.deepEqual(JSON.parse(r.content[0].text).rows,rows);
 assert.ok(seen.some(a=>a[0]==="eq"&&a[1]==="user_id"&&a[2]==="synthetic-owner"));
 assert.ok(seen.some(a=>a[0]==="eq"&&a[1]==="duplicate_candidate"&&a[2]===false));
 assert.ok(!seen.some(a=>a[0]==="select"&&a[1].includes("raw_payload")));
});
test("fetch verifies parent ownership before reading laps and segments",async()=>{
 const c={from(name){assert.equal(name,"trainingiq_connector_workouts");return {select(){return this;},eq(){return this;},maybeSingle(){return Promise.resolve({data:null,error:null});}};}};
 await assert.rejects(()=>readTool(c,"synthetic-owner","fetch",{id:"workout:other-owner"}),/not_found/);
});

test("combined history is bounded, owner-filtered, and excludes raw payloads",async()=>{
 const seen=[];const rows=[{id:"synthetic-1",sources:["garmin","strava"],duration_source:"garmin_timer",avg_hr_source:"garmin"}];
 const query={select(...a){seen.push(["select",...a]);return this;},eq(...a){seen.push(["eq",...a]);return this;},gte(){return this;},lte(){return this;},order(){return this;},range(){return Promise.resolve({data:rows,error:null});}};
 const c={from(name){assert.equal(name,"trainingiq_combined_workouts");return query;}};
 const r=await readTool(c,"synthetic-owner","list_combined_workouts",{from:"2026-01-01",to:"2026-01-31"});
 assert.deepEqual(JSON.parse(r.content[0].text).rows,rows);
 assert.ok(seen.some(a=>a[0]==="eq"&&a[1]==="user_id"&&a[2]==="synthetic-owner"));
 assert.ok(!seen.some(a=>a[0]==="select"&&a[1].includes("raw_payload")));
 assert.deepEqual(parseDocumentId("combined:garmin:123"),{kind:"combined",value:"garmin:123"});
});
test("combined document checks ownership before fetching source records",async()=>{
 const c={from(name){assert.equal(name,"trainingiq_combined_workouts");return {select(){return this;},eq(){return this;},maybeSingle(){return Promise.resolve({data:null,error:null});}};}};
 await assert.rejects(()=>readTool(c,"synthetic-owner","fetch",{id:"combined:other-owner"}),/not_found/);
});

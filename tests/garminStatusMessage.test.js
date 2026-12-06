import test from "node:test";
import assert from "node:assert/strict";
import {garminStatusMessage} from "../data/garminStatusMessage.js";
test("Garmin 5xx is not reported as invalid credentials",()=>{
 for(const httpStatus of [500,502,503,599]){
  const msg=garminStatusMessage({status:"token_rejected",httpStatus});
  assert.match(msg,/tijdelijk niet beschikbaar/);assert.match(msg,new RegExp("HTTP "+httpStatus));assert.doesNotMatch(msg,/toegang geweigerd/);
 }
});
test("authorization and rate limits get distinct messages",()=>{
 for(const httpStatus of [401,403])assert.match(garminStatusMessage({status:"token_rejected",httpStatus}),/toegang geweigerd/);
 assert.match(garminStatusMessage({status:"token_rejected",httpStatus:429}),/beperkt tijdelijk/);
});
test("missing status, missing secret and unknown status fail safely",()=>{
 assert.match(garminStatusMessage({status:"missing_secret"}),/secret ontbreekt/);
 assert.match(garminStatusMessage({status:"token_rejected"}),/Oorzaak onbekend/);
 assert.equal(garminStatusMessage(null),"Garmin niet verbonden.");
 assert.doesNotMatch(garminStatusMessage({status:"unknown",secret:"private"}),/private/);
});

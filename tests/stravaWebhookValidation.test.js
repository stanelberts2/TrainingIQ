import test from "node:test";
import assert from "node:assert/strict";
import {validateWebhookEvent} from "../supabase/functions/strava-webhook/validateEvent.js";
test("webhook validates bounded event identities and strips arbitrary payload",()=>{
 const now=Date.parse("2025-01-01T10:00:00Z");
 const e={object_type:"activity",aspect_type:"create",object_id:123,owner_id:456,subscription_id:789,event_time:now/1000,updates:{unexpected:"x"},other:"x"};
 assert.deepEqual(validateWebhookEvent(e,now),{object_type:"activity",aspect_type:"create",object_id:"123",owner_id:"456",subscription_id:"789",event_time:now/1000,updates:{}});
 for(const patch of [{owner_id:"x"},{event_time:0},{subscription_id:null},{aspect_type:"invalid"},{object_type:"other"}])assert.equal(validateWebhookEvent({...e,...patch},now),null);
});

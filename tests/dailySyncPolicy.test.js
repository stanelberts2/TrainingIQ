import test from "node:test";
import assert from "node:assert/strict";
import {localSyncDay,dailySyncKey,dailySyncDue} from "../data/dailySyncPolicy.js";
test("daily sync follows local midnight and account-specific state",()=>{
 const now=new Date("2025-01-01T23:10:00Z");
 assert.equal(localSyncDay(now),"2025-01-02");assert.notEqual(dailySyncKey("a"),dailySyncKey("b"));
 const q={owner:"a",lastSuccessfulDay:"2025-01-01",now};
 assert.equal(dailySyncDue(q),true);
 assert.equal(dailySyncDue({...q,lastSuccessfulDay:"2025-01-02"}),false);
 assert.equal(dailySyncDue({...q,busy:true}),false);
 assert.equal(dailySyncDue({...q,visible:false}),false);
 assert.equal(dailySyncDue({...q,lastAttemptAt:now.getTime()-60000}),false);
 assert.equal(dailySyncDue({...q,owner:null}),false);
});

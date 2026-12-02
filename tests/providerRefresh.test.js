import test from "node:test";
import assert from "node:assert/strict";
import {normalizeStrava,normalizeIntervals,deduplicate,recentRange} from "../supabase/functions/trainingiq-provider-refresh/sourceSummary.js";
test("normalized source rows keep explicit units and missing values",()=>{
 const a=normalizeStrava({id:123,start_date_local:"2025-01-01T10:00:00Z",moving_time:1800,distance:0,average_heartrate:0,map:{coordinates:[1,2]}});
 assert.equal(a.distance_m,0);assert.equal(a.avg_hr,null);assert.equal(a.duration_seconds,1800);assert.equal(a.map,undefined);
 const b=normalizeIntervals({id:"i123",start_date_local:"2025-01-01T10:00:00",moving_time:1800,distance:6000,icu_training_load:42});
 assert.equal(b.load,42);assert.equal(b.avg_hr,null);assert.equal(b.distance_m,6000);
 assert.equal(normalizeStrava({id:123,start_date_local:"2025-02-31T10:00:00"}),null);
 assert.equal(deduplicate([b,null,b]).length,1);
 assert.equal(recentRange(new Date("2025-01-01T23:10:00Z")).end,"2025-01-02");
});

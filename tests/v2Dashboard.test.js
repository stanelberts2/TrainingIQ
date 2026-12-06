import test from "node:test";import assert from "node:assert/strict";import {amsterdamDay,shiftDay,num,mean,dailySeries,summary,volumeBins,lastMeasurement,recentCalendarMonths,fitCoverageSummary} from "../data/v2Helpers.js";
test("Amsterdam date and year rollover",()=>{assert.equal(amsterdamDay(new Date("2026-11-30T23:30:00Z")),"2026-12-01");assert.equal(shiftDay("2026-01-01",-1),"2025-12-31")});
test("missing is not zero",()=>{assert.equal(num(null),null);assert.equal(num(""),null);assert.equal(num(0),0);assert.equal(mean([null,0,10]),5);assert.equal(mean([null]),null)});
test("sparse VO2 data is not imputed",()=>{const r=[{calendar_date:"2026-11-01",vo2:55},{calendar_date:"2026-11-03",vo2:null}];assert.deepEqual(dailySeries(r,"vo2","2026-11-01","2026-11-03").map(p=>p.value),[55,null,null]);assert.deepEqual(lastMeasurement(r,"vo2"),{date:"2026-11-01",value:55})});
test("duration and distance coverage",()=>{const r=[{duration_min:40,distance_km:7},{duration_min:null,distance_km:0}];assert.deepEqual(summary(r),{count:2,minutes:40,km:7,durationCount:1,distanceCount:1})});
test("rolling 7 day bins include gaps",()=>{const r=[{date:"2026-11-01",duration_min:40},{date:"2026-11-09",duration_min:60},{date:"2026-11-10",duration_min:null}];assert.deepEqual(volumeBins(r,"2026-11-01","2026-11-21").map(x=>[x.minutes,x.count,x.durationCount]),[[40,1,1],[60,2,1],[null,0,0]])});

test("erg evidence periods include their newest date and do not fall back to older usable laps",()=>{
 const rows=[{date:"2026-03-31",usable:false},{date:"2026-03-01",usable:false},{date:"2026-02-28",usable:true},{date:"2026-01-15",usable:true}];
 assert.deepEqual(recentCalendarMonths(rows,1).map(r=>r.date),["2026-03-31","2026-03-01"]);
 assert.equal(recentCalendarMonths(rows,1).filter(r=>r.usable).length,0);
 assert.equal(recentCalendarMonths(rows,3).filter(r=>r.usable).length,2);
});

test("FIT without laps is not counted as lap availability",()=>{
 const rows=[{fit_status:"complete",lap_count:5,stream_status:"complete",match_status:"matched"},{fit_status:"no_laps",lap_count:0,stream_status:"complete",match_status:"garmin_only"},{fit_status:null,stream_status:null,match_status:"ambiguous"},{fit_status:"complete",lap_count:null,stream_status:"failed",match_status:"distance_conflict"}];
 assert.deepEqual(fitCoverageSummary(rows),{total:4,streams:2,missingStreams:2,laps:1,noLaps:1,matched:1,unresolved:2,garminOnly:1});
});

import test from "node:test";
import assert from "node:assert/strict";
import {normalizeStreams,normalizeIntervals} from "../supabase/functions/trainingiq-source-details/normalize.js";
test("streams keep aligned source offsets and omit GPS and missing values",()=>{
 const a=normalizeStreams([{type:"time",data:[0,1,3]},{type:"heartrate",data:[140,null,142]},{type:"distance",data:[0,3,9]},{type:"latlng",data:[[1,2],[3,4],[5,6]]},{type:"cadence",data:[90]}]);
 assert.equal(a.status,"complete");assert.deepEqual(a.points,[{t:0,hr:140,distance_m:0},{t:1,distance_m:3},{t:3,hr:142,distance_m:9}]);
 assert.equal(normalizeStreams({time:{data:[0,2]},heartrate:{data:[130,132]}}).coverage.hr,2);
 assert.throws(()=>normalizeStreams({time:{data:[0,0]}}),/invalid_time/);
});
test("interval source indexes are not mistaken for time; manual evidence is explicit",()=>{
 const a=normalizeIntervals({icu_intervals:[{type:"WORK",start_index:7,end_index:21,moving_time:60,distance:250,average_heartrate:160}],manual_laps:[{start_time:1,elapsed_time:30,distance:100}]});
 assert.equal(a[0].start_index,7);assert.equal(a[0].start_offset_s,null);assert.equal(a[1].manual_evidence,false);assert.equal(a[0].avg_hr,160);
});

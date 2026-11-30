import assert from "node:assert/strict";
import { getRunningProgressSummary } from "../data/runningProgressSummary.js";
import { getIntervalPeriodProgress } from "../data/intervalPeriodProgress.js";
import { getZ2PeriodProgress } from "../data/z2PeriodProgress.js";

function workout(id, date, family, reps = 6, distance = 1000, hr = 168) {
  const intervals = [];
  if (family !== "z2") for (let i = 0; i < reps; i++) {
    intervals.push({ durationSeconds: distance / 1000 * 240, distanceMeters: distance, avgHr: hr, lapRole: "work" });
    if (i < reps - 1) intervals.push({ durationSeconds: 120, distanceMeters: 100, avgHr: hr, lapRole: "recovery" });
  }
  intervals.forEach((lap, i) => {
    lap.intervalIndex = i + 1;
    lap.rawPayload = { analysisLapSource: "intervals_icu_manual", sourceKind: "intervals_icu_manual", manualDetection: "explicit" };
  });
  return { id, date, title: family === "z2" ? "Z2 easy run" : `${family} ${reps} repeats`, sport: "running", workoutType: family,
    durationMin: 60, distanceKm: 10, avgHr: family === "z2" ? 140 : hr, intervals,
    rawPayload: { reviewContext: { trainingGoal: family } } };
}
function timeWorkout(id, date) {
  const result = workout(id, date, "threshold", 2, 2300);
  result.title = "2x10 min threshold";
  result.intervals.filter((lap) => lap.lapRole === "work").forEach((lap) => { lap.durationSeconds = 600; });
  return result;
}
const z = workout("z", "2026-08-25", "z2");
const t = timeWorkout("t", "2026-08-20");
const v = workout("v", "2026-08-15", "vo2");
const data = [z, t, v, workout("z0", "2026-08-01", "z2")];
const summary = (selected, list = data) => getRunningProgressSummary(selected, list).domains;
assert.deepEqual(Object.values(summary(z)).map((d) => d.endpoint.id), ["z", "t", "v"]);
assert.equal(summary(z).threshold.route, "threshold_time_repeats");
assert.deepEqual(Object.values(summary(t)).map((d) => d.endpoint.id), ["z0", "t", "v"]);
assert.equal(summary(z, [z, v]).threshold.reason, "no_supported_threshold_sessions");
assert.equal(summary(z, [z, v]).vo2.endpoint.id, "v");
const older = Array.from({ length: 5 }, (_, i) => workout(`old${i}`, `2026-07-0${i + 1}`, "threshold"));
assert.equal(summary(z, [...data, ...older]).threshold.endpoint.id, "t");
assert.equal(summary(z, [...data, ...older]).threshold.status, "insufficient_data");
const short = workout("short", "2026-08-23", "vo2", 18, 400);
assert.equal(summary(z, [...data, short]).vo2.endpoint.id, "short");
assert.equal(summary(z, [...data, short]).vo2.comparisonKey, "vo2_run_distance_400");
const missing = [1, 2, 3].map((i) => workout(`missing${i}`, `2026-08-0${i}`, "vo2", 6, 1000, null));
const missingResult = summary(z, [z, t, ...missing]);
assert.equal(missingResult.vo2.avgWorkHr.status, "unavailable");
assert.equal(missingResult.vo2.avgWorkPace.status, "available");
assert.deepEqual(missingResult.z2, summary(z, [z, t]).z2);
assert.deepEqual(missingResult.threshold, summary(z, [z, t]).threshold);
const future = workout("future", "2026-09-01", "vo2");
assert.deepEqual(summary(z, [...data, future]), summary(z));
const unsupported = ["race", "hyrox"].map((family) => workout(family, "2026-08-24", family));
unsupported[1].sport = "hyrox";
assert.deepEqual(summary(z, [...data, ...unsupported]), summary(z));
// Mapping preserves the central helpers' metric values exactly.
const original = getIntervalPeriodProgress(missing[2], missing);
assert.equal(missingResult.vo2.avgWorkPace.baseline, original.metrics.avgWorkPace.baselineSecPerKm);
assert.equal(missingResult.vo2.avgWorkPace.deltaSecPerKm, original.metrics.avgWorkPace.deltaSecPerKm);
assert.equal(summary(z).z2.pace.status, getZ2PeriodProgress(z, data).metrics.avgPace.status);
const ancient = workout("ancient", "2025-01-01", "vo2");
assert.equal(summary(z, [z, ancient]).vo2.status, "unavailable");
console.log("Running progress summary: 8 cases passed; endpoint, missing data and mapping checks passed.");

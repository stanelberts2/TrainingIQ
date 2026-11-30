import assert from "node:assert/strict";
import { createPerformanceEvidence, getWorkoutPerformanceEvidence } from "../data/performanceEvidence.js";
import { getMetricDefinition } from "../data/metricRegistry.js";
import { getVo2AnalysisMetrics } from "../data/vo2Metrics.js";
import { getThresholdAnalysisMetrics } from "../data/thresholdMetrics.js";
import { getZ2PeriodProgress } from "../data/z2PeriodProgress.js";
import { getRunningProgressSummary } from "../data/runningProgressSummary.js";
import { getWorkoutAnalysisRoute } from "../data/analysisRouting.js";

const evidence = createPerformanceEvidence({ metricId: "avg_work_pace", value: 230 });
assert.equal(evidence.measurementType, "derived");
assert.equal(evidence.source, "trainingiq");
assert.equal(evidence.metricId, "avg_work_pace");
assert.equal(evidence.unit, "s/km");
for (const metricId of ["avg_work_hr", "z2_decoupling"]) {
  for (const value of [null, undefined, "", "  "]) {
    const item = createPerformanceEvidence({ metricId, value });
    assert.equal(item.value, null);
    assert.equal(item.status, "unavailable");
  }
}
assert.equal(createPerformanceEvidence({ metricId: "z2_decoupling", value: 0 }).status, "available");
assert.equal(createPerformanceEvidence({ metricId: "avg_work_hr", value: NaN }).status, "invalid");
assert.equal(createPerformanceEvidence({ metricId: "avg_work_hr", value: Infinity }).value, null);
const external = ["garmin_recording", "garmin_manual_export"].map((source) => createPerformanceEvidence({ metricId: "race_time", value: 1200, source, sourceFamily: "garmin_firstbeat", sourceType: "device" }));
assert.equal(external[0].sourceFamily, external[1].sourceFamily);
assert.notEqual(external[0].evidenceId, external[1].evidenceId);
assert.throws(() => getMetricDefinition("missing"), RangeError);
assert.throws(() => createPerformanceEvidence({ metricId: "missing", value: 1 }), RangeError);

function workout(family, reps = 6, distance = 1000, duration = 240) {
  const intervals = [];
  for (let i = 0; i < reps; i++) {
    intervals.push({ distanceMeters: distance, durationSeconds: duration, avgHr: 168 });
    if (i < reps - 1) intervals.push({ distanceMeters: 100, durationSeconds: 120, avgHr: 130 });
  }
  intervals.forEach((lap, i) => { lap.intervalIndex = i + 1; lap.rawPayload = { analysisLapSource: "strava", stravaLapId: String(i) }; });
  return { id: family, date: "2026-08-20", title: `${family} repeats`, sport: "running", workoutType: family,
    durationMin: 60, distanceKm: 10, avgHr: 140, intervals,
    rawPayload: { reviewContext: { trainingGoal: family } } };
}
for (const [w, helper] of [[workout("vo2", 18, 400, 92), getVo2AnalysisMetrics], [workout("vo2"), getVo2AnalysisMetrics], [workout("threshold"), getThresholdAnalysisMetrics], [workout("threshold", 2, 2300, 600), getThresholdAnalysisMetrics]]) {
  const original = structuredClone(w);
  const before = helper(w);
  const route = getWorkoutAnalysisRoute(w);
  const summary = getRunningProgressSummary(w, [w]);
  const rows = getWorkoutPerformanceEvidence(w);
  assert.equal(rows.find((r) => r.metricId === "avg_work_pace").value, before.avgWorkPace || null);
  assert.equal(rows.find((r) => r.metricId === "avg_work_hr").value, before.avgWorkHr);
  assert.equal(rows.find((r) => r.metricId === "pace_decay").value, before.decayPct);
  assert.deepEqual(helper(w), before);
  assert.deepEqual(getWorkoutAnalysisRoute(w), route);
  assert.deepEqual(getRunningProgressSummary(w, [w]), summary);
  assert.deepEqual(w, original);
}
const z2 = { ...workout("z2"), title: "Z2 easy run", intervals: [] };
const before = getZ2PeriodProgress(z2, [z2]);
const rows = getWorkoutPerformanceEvidence(z2);
assert.equal(rows.find((r) => r.metricId === "z2_decoupling").value, null);
assert.equal(rows.find((r) => r.metricId === "z2_decoupling").status, "unavailable");
assert.equal(rows.find((r) => r.metricId === "z2_speed_hr_efficiency").value, before.sessions[0].efficiency);
assert.deepEqual(getZ2PeriodProgress(z2, [z2]), before);
const noHr = workout("vo2");
noHr.intervals.forEach((lap) => { lap.avgHr = null; });
assert.equal(getWorkoutPerformanceEvidence(noHr).find((r) => r.metricId === "avg_work_hr").value, null);
const overUnder = { ...workout("threshold"), title: "Threshold over under" };
overUnder.intervals = [
  [1000, 360], [485, 120], [360, 120], [480, 120],
  [350, 120], [475, 120], [345, 120], [900, 360],
].map(([distanceMeters, durationSeconds], index) => ({
  distanceMeters, durationSeconds, intervalIndex: index + 1, avgHr: 150,
  rawPayload: { analysisLapSource: "strava", stravaLapId: String(index) },
}));
const overRoute = getWorkoutAnalysisRoute(overUnder);
assert.equal(overRoute.analysisRoute, "threshold_over_under");
assert.deepEqual(getWorkoutPerformanceEvidence(overUnder), []);
assert.deepEqual(getWorkoutAnalysisRoute(overUnder), overRoute);
console.log("Performance evidence: registry, missing values, provenance and unchanged-output checks passed.");

import assert from "node:assert/strict";
import { getIntervalProgress } from "../data/intervalProgress.js";

function lap(index, distanceMeters, durationSeconds, overrides = {}) {
  return {
    intervalIndex: index,
    name: `Lap ${index}`,
    lapRole: "work",
    distanceMeters,
    durationSeconds,
    avgHr: 168,
    maxHr: 178,
    rawPayload: {
      analysisLapSource: "intervals_icu_manual",
      sourceKind: "intervals_icu_manual",
      manualDetection: "explicit",
    },
    ...overrides,
  };
}

function recovery(index, durationSeconds = 120) {
  return lap(index, 160, durationSeconds, { lapRole: "recovery", avgHr: 135, maxHr: 150 });
}

function workout({ id, date, title, workoutType = "threshold", intervals }) {
  return {
    id,
    date,
    sport: "running",
    title,
    workoutType,
    durationMin: 60,
    distanceKm: 10,
    avgHr: 150,
    maxHr: 180,
    intervals,
    rawPayload: { reviewContext: {} },
  };
}

function distanceRepeatsFromMetrics(reps, distanceMeters, avgPace, avgHr, decayPct) {
  const p = decayPct / 100;
  const paceDelta = p ? (p * avgPace) / (1 + (p / 2)) : 0;
  const firstPace = avgPace - (paceDelta / 2);
  const lastPace = avgPace + (paceDelta / 2);
  const middlePace = avgPace;
  const paces = reps >= 6
    ? [firstPace, firstPace, middlePace, middlePace, lastPace, lastPace]
    : Array.from({ length: reps }, () => avgPace);
  const intervals = [];
  paces.slice(0, reps).forEach((pace, index) => {
    intervals.push(lap((index * 2) + 1, distanceMeters, pace * (distanceMeters / 1000), { avgHr }));
    if (index < reps - 1) intervals.push(recovery((index * 2) + 2));
  });
  return intervals;
}

function thresholdDistance(id, date, reps, distanceMeters, avgPace, avgHr = 168, decayPct = 0) {
  return workout({
    id,
    date,
    title: `${reps}x${distanceMeters} threshold`,
    intervals: distanceRepeatsFromMetrics(reps, distanceMeters, avgPace, avgHr, decayPct),
  });
}

{
  const selected = thresholdDistance("selected", "2026-08-20", 6, 1000, 264, 166, 2);
  const workouts = [
    selected,
    thresholdDistance("h1", "2026-08-10", 6, 1000, 270, 168, 4),
    thresholdDistance("h2", "2026-08-01", 6, 1000, 268, 167, 3),
    thresholdDistance("h3", "2026-07-20", 6, 1000, 272, 169, 3.5),
  ];
  const result = getIntervalProgress(selected, workouts);

  assert.equal(result.status, "comparable");
  assert.equal(result.historical.availableExact, 3);
  assert.equal(result.historical.baselineSessionsUsed, 3);
  assert.equal(Math.round(result.metrics.avgWorkPace.baselineSecPerKm), 270);
  assert.equal(Math.round(result.metrics.avgWorkPace.deltaSecPerKm), -6);
  assert.equal(Math.round(result.metrics.avgWorkHr.baselineBpm), 168);
  assert.equal(Math.round(result.metrics.avgWorkHr.deltaBpm), -2);
  assert.equal(result.metrics.paceDecay.baselinePercent.toFixed(1), "3.5");
  assert.equal(result.metrics.paceDecay.deltaPercentagePoints.toFixed(1), "-1.5");
}

{
  const selected = thresholdDistance("selected", "2026-08-20", 6, 1000, 264, 166, 2);
  const workouts = [
    selected,
    thresholdDistance("oldest-unused", "2026-07-01", 6, 1000, 290, 180, 9),
    thresholdDistance("recent-3", "2026-08-01", 6, 1000, 272, 169, 3.5),
    thresholdDistance("recent-2", "2026-08-10", 6, 1000, 268, 167, 3),
    thresholdDistance("recent-1", "2026-08-15", 6, 1000, 270, 168, 4),
  ];
  const result = getIntervalProgress(selected, workouts);

  assert.deepEqual(result.historical.workoutIds, ["recent-1", "recent-2", "recent-3"]);
  assert.equal(Math.round(result.metrics.avgWorkPace.baselineSecPerKm), 270);
}

{
  const selected = thresholdDistance("selected", "2026-08-20", 6, 1000, 264, 166, 2);
  const result = getIntervalProgress(selected, [
    selected,
    thresholdDistance("only-history", "2026-08-01", 6, 1000, 270, 168, 4),
  ]);

  assert.equal(result.status, "limited_data");
  assert.equal(result.metrics.avgWorkPace.status, "available");
}

{
  const selected = thresholdDistance("selected", "2026-08-20", 6, 1000, 264, 166, 2);
  const result = getIntervalProgress(selected, [selected]);

  assert.equal(result.status, "insufficient_data");
  assert.equal(result.historical.availableExact, 0);
  assert.equal(result.metrics.avgWorkPace.status, "unavailable");
}

{
  const selected = thresholdDistance("selected", "2026-08-20", 6, 1000, 264, 166, 2);
  const missingHr = thresholdDistance("missing-hr", "2026-08-10", 6, 1000, 270, 0, 4);
  missingHr.intervals = missingHr.intervals.map((interval) => interval.lapRole === "work" ? { ...interval, avgHr: null } : interval);
  const result = getIntervalProgress(selected, [
    selected,
    missingHr,
    thresholdDistance("hr-1", "2026-08-01", 6, 1000, 268, 167, 3),
    thresholdDistance("hr-2", "2026-07-20", 6, 1000, 272, 169, 3.5),
  ]);

  assert.equal(result.metrics.avgWorkPace.historicalSampleCount, 3);
  assert.equal(result.metrics.avgWorkHr.historicalSampleCount, 2);
  assert.equal(Math.round(result.metrics.avgWorkHr.baselineBpm), 168);
}

{
  const selected = thresholdDistance("selected", "2026-08-20", 6, 1000, 264, 166, 2);
  const nativeHr = thresholdDistance("native-hr", "2026-08-10", 6, 1000, 270, 0, 4);
  nativeHr.intervals = nativeHr.intervals.map((interval) => interval.lapRole === "work"
    ? { ...interval, avgHr: null, average_heartrate: 171 }
    : interval);
  const result = getIntervalProgress(selected, [selected, nativeHr]);

  assert.equal(result.metrics.avgWorkHr.status, "available");
  assert.equal(Math.round(result.metrics.avgWorkHr.baselineBpm), 171);
  assert.equal(result.debug.baselineWorkouts[0].avgWorkHr, 171);
  assert.equal(result.debug.baselineWorkouts[0].workLapsWithAvgHr, 6);
}

{
  const selected = thresholdDistance("selected", "2026-08-20", 6, 1000, 264, 166, 2);
  const result = getIntervalProgress(selected, [
    selected,
    thresholdDistance("similar-not-exact", "2026-08-01", 5, 1000, 270, 168, 4),
  ]);

  assert.equal(result.status, "insufficient_data");
  assert.equal(result.historical.availableExact, 0);
}

console.log("intervalProgress tests passed");

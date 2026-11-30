import assert from "node:assert/strict";
import { getHistoricalComparableWorkouts } from "../data/historicalComparableWorkouts.js";

function lap(index, distanceMeters, durationSeconds, overrides = {}) {
  return {
    intervalIndex: index,
    name: `Lap ${index}`,
    lapRole: "work",
    distanceMeters,
    durationSeconds,
    avgHr: 165,
    maxHr: 176,
    rawPayload: {
      analysisLapSource: "intervals_icu_manual",
      sourceKind: "intervals_icu_manual",
      manualDetection: "explicit",
    },
    ...overrides,
  };
}

function recovery(index, durationSeconds = 90) {
  return lap(index, 140, durationSeconds, { lapRole: "recovery", avgHr: 135, maxHr: 150 });
}

function workout({ id, date, title, workoutType, sport = "running", intervals = [] }) {
  return {
    id,
    date,
    sport,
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

function distanceRepeats(reps, distanceMeters, durationSeconds, recoverySeconds = 90) {
  const intervals = [];
  for (let rep = 0; rep < reps; rep += 1) {
    intervals.push(lap((rep * 2) + 1, distanceMeters, durationSeconds));
    if (rep < reps - 1) intervals.push(recovery((rep * 2) + 2, recoverySeconds));
  }
  return intervals;
}

function timeRepeats(reps, durationSeconds, distanceMeters, recoverySeconds = 120) {
  const intervals = [];
  for (let rep = 0; rep < reps; rep += 1) {
    intervals.push(lap((rep * 2) + 1, distanceMeters, durationSeconds));
    if (rep < reps - 1) intervals.push(recovery((rep * 2) + 2, recoverySeconds));
  }
  return intervals;
}

function vo2Distance(id, date, reps, distance, duration) {
  return workout({
    id,
    date,
    title: `Vo2 ${reps}x${distance}`,
    workoutType: "vo2max",
    intervals: distanceRepeats(reps, distance, duration, 60),
  });
}

function thresholdDistance(id, date, reps, distance, duration) {
  return workout({
    id,
    date,
    title: `${reps}x${distance} threshold`,
    workoutType: "threshold",
    intervals: distanceRepeats(reps, distance, duration, 120),
  });
}

function thresholdTime(id, date, reps, duration, distance) {
  return workout({
    id,
    date,
    title: `${reps}x${Math.round(duration / 60)} min threshold`,
    workoutType: "threshold",
    intervals: timeRepeats(reps, duration, distance, 120),
  });
}

{
  const selected = vo2Distance("selected-18x400", "2026-08-20", 18, 400, 92);
  const result = getHistoricalComparableWorkouts(selected, [
    selected,
    vo2Distance("similar-20x400", "2026-03-10", 20, 400, 92),
    vo2Distance("exact-18x400", "2026-02-18", 18, 400, 92),
    vo2Distance("one-day-outside-lookback", "2026-02-17", 18, 400, 92),
    vo2Distance("too-old-18x400", "2025-01-01", 18, 400, 92),
    vo2Distance("future-18x400", "2026-08-25", 18, 400, 92),
  ]);

  assert.deepEqual(result.exact.map((item) => item.id), ["exact-18x400"]);
  assert.deepEqual(result.similar.map((item) => item.id), ["similar-20x400"]);
  assert.equal(result.counts.checked, 2);
}

{
  const selected = thresholdDistance("selected-6x1000-threshold", "2026-08-20", 6, 1000, 260);
  const result = getHistoricalComparableWorkouts(selected, [
    selected,
    thresholdDistance("exact-6x1000-threshold", "2026-08-10", 6, 1000, 260),
    thresholdDistance("similar-5x1000-threshold", "2026-08-01", 5, 1000, 260),
    thresholdDistance("excluded-18x400-threshold", "2026-07-20", 18, 400, 92),
    vo2Distance("excluded-6x1000-vo2", "2026-07-01", 6, 1000, 230),
  ]);

  assert.deepEqual(result.exact.map((item) => item.id), ["exact-6x1000-threshold"]);
  assert.deepEqual(result.similar.map((item) => item.id), ["similar-5x1000-threshold"]);
  assert.equal(result.counts.checked, 4);
}

{
  const selected = thresholdTime("selected-2x10-threshold", "2026-08-20", 2, 600, 2284);
  const result = getHistoricalComparableWorkouts(selected, [
    selected,
    thresholdTime("exact-2x10-threshold", "2026-08-10", 2, 600, 2284),
    thresholdTime("similar-3x10-threshold", "2026-08-01", 3, 600, 2284),
    thresholdTime("excluded-5x8-threshold", "2026-07-20", 5, 480, 1810),
  ]);

  assert.deepEqual(result.exact.map((item) => item.id), ["exact-2x10-threshold"]);
  assert.deepEqual(result.similar.map((item) => item.id), ["similar-3x10-threshold"]);
  assert.equal(result.counts.checked, 3);
}

console.log("historicalComparableWorkouts tests passed");

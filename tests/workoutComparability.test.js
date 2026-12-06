import assert from "node:assert/strict";
import { getWorkoutComparability } from "../data/workoutComparability.js";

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

function workout({ title, workoutType, sport = "running", intervals = [] }) {
  return {
    id: title,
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

function vo2Distance(reps, distance, duration) {
  return workout({
    title: `Vo2 ${reps}x${distance}`,
    workoutType: "vo2max",
    intervals: distanceRepeats(reps, distance, duration, 60),
  });
}

function thresholdDistance(reps, distance, duration) {
  return workout({
    title: `${reps}x${distance} threshold`,
    workoutType: "threshold",
    intervals: distanceRepeats(reps, distance, duration, 120),
  });
}

function thresholdTime(reps, duration, distance) {
  return workout({
    title: `${reps}x${Math.round(duration / 60)} min threshold`,
    workoutType: "threshold",
    intervals: timeRepeats(reps, duration, distance, 120),
  });
}

{
  const result = getWorkoutComparability(vo2Distance(18, 400, 92), vo2Distance(20, 400, 92));
  assert.equal(result.level, "similar");
  assert.equal(result.key, "vo2_run_distance_400");
}

{
  const result = getWorkoutComparability(vo2Distance(18, 400, 92), vo2Distance(6, 1000, 230));
  assert.equal(result.level, "none");
  assert.equal(result.comparable, false);
}

{
  const result = getWorkoutComparability(thresholdDistance(6, 1000, 260), thresholdDistance(5, 1000, 260));
  assert.equal(result.level, "similar");
  assert.equal(result.key, "threshold_run_distance_1000");
}

{
  const result = getWorkoutComparability(thresholdDistance(6, 1000, 260), thresholdDistance(6, 1000, 260));
  assert.equal(result.level, "exact");
  assert.equal(result.key, "threshold_run_distance_1000");
}

{
  const result = getWorkoutComparability(thresholdTime(2, 600, 2284), thresholdTime(3, 600, 2284));
  assert.equal(result.level, "similar");
  assert.equal(result.key, "threshold_run_time_600");
}

{
  const result = getWorkoutComparability(thresholdTime(2, 600, 2284), thresholdTime(5, 480, 1810));
  assert.equal(result.level, "none");
  assert.equal(result.comparable, false);
}

{
  const result = getWorkoutComparability(thresholdDistance(6, 1000, 260), thresholdTime(2, 600, 2284));
  assert.equal(result.level, "none");
  assert.equal(result.comparable, false);
}

{
  const result = getWorkoutComparability(vo2Distance(6, 1000, 230), thresholdDistance(6, 1000, 260));
  assert.equal(result.level, "none");
  assert.equal(result.comparable, false);
}

{
  const bikeWorkout = workout({
    sport: "cycling",
    title: "6x1000 threshold bike",
    workoutType: "threshold",
    intervals: distanceRepeats(6, 1000, 260, 120),
  });
  const result = getWorkoutComparability(thresholdDistance(6, 1000, 260), bikeWorkout);
  assert.equal(result.level, "none");
  assert.equal(result.comparable, false);
}

console.log("workoutComparability tests passed");

{
 const a=workout({title:"6x1000 threshold",workoutType:"threshold",intervals:distanceRepeats(6,1000,250,90)});
 const b=workout({title:"6x1000 threshold",workoutType:"threshold",intervals:distanceRepeats(6,1000,250,180)});
 const r=getWorkoutComparability(a,b);
 assert.equal(r.level,"similar");
 assert.ok(r.reasons.includes("different_explicit_recovery"));
 const same=getWorkoutComparability(a,{...a,intervals:distanceRepeats(6,1000,250,94)});
 assert.equal(same.level,"exact");
}

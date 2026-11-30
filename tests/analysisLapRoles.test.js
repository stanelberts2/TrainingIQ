import assert from "node:assert/strict";
import { getAnalysisLapRoles } from "../data/analysisLapRoles.js";
import { getWorkoutAnalysisRoute } from "../data/analysisRouting.js";

function lap(index, distanceMeters, durationSeconds, overrides = {}) {
  return {
    intervalIndex: index,
    name: `Lap ${index}`,
    lapRole: "recovery",
    distanceMeters,
    durationSeconds,
    avgHr: 150,
    rawPayload: {
      analysisLapSource: "intervals_icu_manual",
      sourceKind: "intervals_icu_manual",
      manualDetection: "explicit",
    },
    ...overrides,
  };
}

function workout(overrides = {}) {
  return {
    id: "lap-role-test",
    sport: "running",
    title: "Interval test",
    workoutType: "run",
    durationMin: 60,
    distanceKm: 10,
    avgHr: 145,
    maxHr: 170,
    intervals: [],
    rawPayload: { reviewContext: {} },
    ...overrides,
    rawPayload: {
      reviewContext: {
        ...((overrides.rawPayload || {}).reviewContext || {}),
      },
    },
  };
}

function rolesFor(testWorkout) {
  const route = getWorkoutAnalysisRoute(testWorkout);
  return getAnalysisLapRoles(testWorkout, route);
}

{
  const intervals = [lap(1, 1400, 600)];
  for (let rep = 0; rep < 18; rep += 1) {
    intervals.push(lap((rep * 2) + 2, 400, 92));
    if (rep < 17) intervals.push(lap((rep * 2) + 3, 120, 60));
  }
  intervals.push(lap(37, 900, 360));

  const result = rolesFor(workout({
    title: "Vo2 max intervallen - 18x400m R:1'",
    intervals,
  }));

  assert.equal(result.route.structure, "distance_repeats");
  assert.equal(result.route.workDistance, 400);
  assert.equal(result.counts.work, 18);
  assert.equal(result.counts.recovery, 17);
  assert.equal(result.laps[0].analysisRole, "warmup");
  assert.equal(result.laps.at(-1).analysisRole, "cooldown");
}

{
  const intervals = [lap(1, 1600, 660)];
  for (let rep = 0; rep < 6; rep += 1) {
    intervals.push(lap((rep * 2) + 2, 1000, 260));
    intervals.push(lap((rep * 2) + 3, 250, 180));
  }
  intervals.push(lap(15, 1000, 390));

  const result = rolesFor(workout({
    title: "6x1km threshold",
    intervals,
  }));

  assert.equal(result.route.structure, "distance_repeats");
  assert.equal(result.route.workDistance, 1000);
  assert.equal(result.counts.work, 6);
  assert.equal(result.counts.recovery, 6);
  assert.equal(result.laps.at(-1).analysisRole, "cooldown");
}

{
  const intervals = [
    lap(1, 1000, 340),
    lap(2, 250, 180),
  ];
  for (let rep = 0; rep < 6; rep += 1) {
    intervals.push(lap((rep * 2) + 3, 1000, rep === 5 ? 240 : 224 + rep));
    if (rep < 5) intervals.push(lap((rep * 2) + 4, 250, 180));
  }

  const result = rolesFor(workout({
    title: "Vo2 max intervallen",
    intervals,
  }));

  assert.equal(result.route.analysisRoute, "vo2_distance_repeats");
  assert.equal(result.route.workDistance, 1000);
  assert.equal(result.route.reps, 6);
  assert.equal(result.counts.work, 6);
  assert.equal(result.laps[0].analysisRole, "warmup");
  assert.equal(result.laps.at(-1).analysisRole, "work");
}

{
  const intervals = [lap(1, 1000, 540)];
  for (let rep = 0; rep < 3; rep += 1) {
    intervals.push(lap((rep * 2) + 2, 2200, 600));
    if (rep < 2) intervals.push(lap((rep * 2) + 3, 280, 120));
  }
  intervals.push(lap(8, 900, 420));

  const result = rolesFor(workout({
    title: "3x10 min threshold",
    intervals,
  }));

  assert.equal(result.route.structure, "time_repeats");
  assert.equal(result.route.workDuration, 600);
  assert.equal(result.counts.work, 3);
  assert.equal(result.counts.recovery, 2);
  assert.equal(result.laps[0].analysisRole, "warmup");
  assert.equal(result.laps.at(-1).analysisRole, "cooldown");
}

{
  const intervals = [
    lap(1, 1000, 360),
    lap(2, 485, 120),
    lap(3, 360, 120),
    lap(4, 480, 120),
    lap(5, 350, 120),
    lap(6, 475, 120),
    lap(7, 345, 120),
    lap(8, 900, 360),
  ];

  const result = rolesFor(workout({
    title: "Threshold over under",
    workoutType: "threshold",
    intervals,
  }));

  assert.equal(result.route.analysisRoute, "threshold_over_under");
  assert.equal(result.route.structure, "over_under");
  assert.deepEqual(result.laps.map((item) => item.analysisRole), [
    "warmup",
    "over",
    "under",
    "over",
    "under",
    "over",
    "under",
    "cooldown",
  ]);
}

{
  const intervals = [
    lap(1, 1000, 360),
    lap(2, 485, 120),
    lap(3, 360, 120),
    lap(4, 480, 120),
    lap(5, 350, 120),
    lap(6, 50, 180),
    lap(7, 475, 120),
    lap(8, 355, 120),
    lap(9, 480, 120),
    lap(10, 350, 120),
    lap(11, 900, 360),
  ];

  const result = rolesFor(workout({
    title: "Threshold under over intervals",
    workoutType: "threshold",
    intervals,
  }));

  assert.equal(result.route.analysisRoute, "threshold_over_under");
  assert.deepEqual(result.laps.map((item) => item.analysisRole), [
    "warmup",
    "over",
    "under",
    "over",
    "under",
    "recovery",
    "over",
    "under",
    "over",
    "under",
    "cooldown",
  ]);
}

console.log("analysisLapRoles tests passed");

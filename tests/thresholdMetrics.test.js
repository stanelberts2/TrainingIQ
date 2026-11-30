import assert from "node:assert/strict";
import { getAnalysisBlocks, getEffectiveAnalysisLaps } from "../data/analysisBlocks.js";
import { getThresholdAnalysisMetrics } from "../data/thresholdMetrics.js";
import { getVo2AnalysisMetrics } from "../data/vo2Metrics.js";
import { getWorkoutAnalysisRoute } from "../data/analysisRouting.js";

function lap(index, distanceMeters, durationSeconds, overrides = {}) {
  return {
    intervalIndex: index,
    name: `Lap ${index}`,
    lapRole: "recovery",
    distanceMeters,
    durationSeconds,
    avgHr: 150,
    maxHr: 170,
    rawPayload: {
      analysisLapSource: "intervals_icu_manual",
      sourceKind: "intervals_icu_manual",
      manualDetection: "explicit",
    },
    ...overrides,
  };
}

function workout(intervals, overrides = {}) {
  return {
    id: "threshold-metrics-test",
    sport: "running",
    title: "Threshold test",
    workoutType: "threshold",
    durationMin: 60,
    distanceKm: 10,
    avgHr: 145,
    maxHr: 180,
    intervals,
    rawPayload: { reviewContext: {} },
    ...overrides,
  };
}

function sixByOneKm({ warmupSeconds = 600, recoverySeconds = 180, cooldownSeconds = 360 } = {}) {
  const intervals = [lap(1, 1500, warmupSeconds, { avgHr: 112 })];
  for (let rep = 0; rep < 6; rep += 1) {
    intervals.push(lap((rep * 2) + 2, 1000, rep < 2 ? 260 : rep < 4 ? 264 : 268, { avgHr: rep < 3 ? 166 : 170 }));
    if (rep < 5) intervals.push(lap((rep * 2) + 3, 250, recoverySeconds, { avgHr: 132 }));
  }
  intervals.push(lap(14, 1000, cooldownSeconds, { avgHr: 118 }));
  return intervals;
}

function threeByTenMin({ warmupSeconds = 540, recoverySeconds = 120, cooldownSeconds = 420 } = {}) {
  const intervals = [lap(1, 1000, warmupSeconds, { avgHr: 112 })];
  for (let rep = 0; rep < 3; rep += 1) {
    intervals.push(lap((rep * 2) + 2, 2200, rep < 1 ? 600 : rep < 2 ? 606 : 612, { avgHr: 168 + rep }));
    if (rep < 2) intervals.push(lap((rep * 2) + 3, 250, recoverySeconds, { avgHr: 132 }));
  }
  intervals.push(lap(8, 900, cooldownSeconds, { avgHr: 118 }));
  return intervals;
}

const thresholdTimeRoute2x10 = {
  family: "threshold",
  subtype: "run",
  structure: "time_repeats",
  workDistance: null,
  workDuration: 600,
  reps: 2,
  recovery: 120,
  analysisRoute: "threshold_time_repeats",
  lapSource: "intervals_icu_manual",
  lapCount: 10,
  confidence: 0.8,
  reasons: ["test_route"],
  title: "2x10 min threshold R:2 min",
};

const thresholdTimeRoute3x10 = {
  ...thresholdTimeRoute2x10,
  reps: 3,
  lapCount: 13,
  title: "3x10 min threshold R:2 min",
};

function twoByTenWithAutoKmLaps() {
  return [
    lap(1, 1000, 383, { avgHr: 129, maxHr: 142 }),
    lap(2, 5, 2, { avgHr: 137, maxHr: 139 }),
    lap(3, 1000, 265, { avgHr: 168, maxHr: 174 }),
    lap(4, 1000, 260, { avgHr: 170, maxHr: 176 }),
    lap(5, 284, 74, { avgHr: 171, maxHr: 177, lapRole: "recovery" }),
    lap(6, 28, 120, { avgHr: 132, maxHr: 142, lapRole: "recovery" }),
    lap(7, 1000, 259, { avgHr: 169, maxHr: 175 }),
    lap(8, 1000, 260, { avgHr: 171, maxHr: 177 }),
    lap(9, 306, 80, { avgHr: 172, maxHr: 178, lapRole: "recovery" }),
    lap(10, 750, 360, { avgHr: 126, maxHr: 145 }),
  ];
}

function threeByTenWithAutoKmLaps() {
  return [
    lap(1, 1000, 383, { avgHr: 129, maxHr: 142 }),
    lap(2, 5, 2, { avgHr: 137, maxHr: 139 }),
    lap(3, 1000, 265, { avgHr: 168, maxHr: 174 }),
    lap(4, 1000, 260, { avgHr: 170, maxHr: 176 }),
    lap(5, 284, 74, { avgHr: 171, maxHr: 177, lapRole: "recovery" }),
    lap(6, 28, 120, { avgHr: 132, maxHr: 142, lapRole: "recovery" }),
    lap(7, 1000, 259, { avgHr: 169, maxHr: 175 }),
    lap(8, 1000, 260, { avgHr: 171, maxHr: 177 }),
    lap(9, 306, 80, { avgHr: 172, maxHr: 178, lapRole: "recovery" }),
    lap(10, 30, 120, { avgHr: 132, maxHr: 142, lapRole: "recovery" }),
    lap(11, 1000, 264, { avgHr: 169, maxHr: 175 }),
    lap(12, 1000, 263, { avgHr: 171, maxHr: 177 }),
    lap(13, 286, 75, { avgHr: 172, maxHr: 178, lapRole: "recovery" }),
  ];
}

{
  const testWorkout = workout(sixByOneKm(), { title: "6x1km threshold" });
  const route = getWorkoutAnalysisRoute(testWorkout);
  const metrics = getThresholdAnalysisMetrics(testWorkout, route);

  assert.equal(route.analysisRoute, "threshold_distance_repeats");
  assert.equal(route.workDistance, 1000);
  assert.equal(route.reps, 6);
  assert.equal(metrics.reps, 6);
  assert.equal(metrics.durationSeconds, 1584);
  assert.equal(metrics.distanceMeters, 6000);
  assert.equal(metrics.avgWorkPace, 264);
  assert.equal(metrics.fastestPace, 260);
  assert.equal(metrics.slowestPace, 268);
  assert.equal(Math.round(metrics.avgWorkHr), 168);
  assert.equal(Math.round(metrics.decayPct * 10) / 10, 3.1);
  assert.equal(metrics.recoveryCount, 5);
  assert.equal(metrics.avgRecoveryDuration, 180);
}

{
  const testWorkout = workout(threeByTenMin(), { title: "3x10 min threshold" });
  const route = getWorkoutAnalysisRoute(testWorkout);
  const metrics = getThresholdAnalysisMetrics(testWorkout, route);

  assert.equal(route.analysisRoute, "threshold_time_repeats");
  assert.equal(route.workDuration, 600);
  assert.equal(route.reps, 3);
  assert.equal(metrics.reps, 3);
  assert.equal(metrics.durationSeconds, 1818);
  assert.equal(metrics.distanceMeters, 6600);
  assert.equal(Math.round(metrics.avgWorkPace), 275);
  assert.equal(metrics.fastestPace, 600 / 2.2);
  assert.equal(metrics.slowestPace, 612 / 2.2);
  assert.equal(Math.round(metrics.avgWorkHr), 169);
  assert.equal(metrics.recoveryCount, 2);
  assert.equal(metrics.avgRecoveryDuration, 120);
}

{
  const testWorkout = workout(twoByTenWithAutoKmLaps(), { title: "2x10 min threshold R:2 min" });
  const blocks = getAnalysisBlocks(testWorkout, thresholdTimeRoute2x10);
  const effectiveLaps = getEffectiveAnalysisLaps(testWorkout, thresholdTimeRoute2x10);
  const metrics = getThresholdAnalysisMetrics(testWorkout, thresholdTimeRoute2x10);

  assert.equal(blocks.workBlocks.length, 2);
  assert.equal(blocks.workBlocks[0].durationSeconds, 599);
  assert.equal(blocks.workBlocks[0].distanceMeters, 2284);
  assert.deepEqual(blocks.workBlocks[0].sourceLapIndexes, [3, 4, 5]);
  assert.equal(blocks.recoveryBlocks.length, 1);
  assert.equal(blocks.recoveryBlocks[0].durationSeconds, 120);
  assert.deepEqual(blocks.recoveryBlocks[0].sourceLapIndexes, [6]);
  assert.equal(metrics.reps, 2);
  assert.equal(metrics.reconstructedWorkBlocks.length, 2);
  assert.equal(metrics.recoveryCount, 1);
  assert.deepEqual(effectiveLaps.slice(0, 10).map((lap) => lap.effectiveAnalysisRole), [
    "warmup",
    "warmup",
    "work",
    "work",
    "work",
    "recovery",
    "work",
    "work",
    "work",
    "cooldown",
  ]);
}

{
  const testWorkout = workout(threeByTenWithAutoKmLaps(), { title: "3x10 min threshold R:2 min" });
  const blocks = getAnalysisBlocks(testWorkout, thresholdTimeRoute3x10);
  const effectiveLaps = getEffectiveAnalysisLaps(testWorkout, thresholdTimeRoute3x10);
  const metrics = getThresholdAnalysisMetrics(testWorkout, thresholdTimeRoute3x10);

  assert.equal(blocks.workBlocks.length, 3);
  assert.deepEqual(blocks.workBlocks.map((block) => block.sourceLapIndexes), [[3, 4, 5], [7, 8, 9], [11, 12, 13]]);
  assert.equal(metrics.reps, 3);
  assert.equal(metrics.reconstructedWorkBlocks.length, 3);
  assert.equal(metrics.recoveryCount, 2);
  assert.equal(effectiveLaps[0].effectiveAnalysisRole, "warmup");
  assert.equal(effectiveLaps[4].effectiveAnalysisRole, "work");
  assert.equal(effectiveLaps[5].effectiveAnalysisRole, "recovery");
  assert.equal(effectiveLaps[12].effectiveAnalysisRole, "work");
}

{
  const base = getThresholdAnalysisMetrics(workout(sixByOneKm(), { title: "6x1km threshold" }));
  const changedWarmup = getThresholdAnalysisMetrics(workout(sixByOneKm({ warmupSeconds: 1200 }), { title: "6x1km threshold" }));
  const changedRecovery = getThresholdAnalysisMetrics(workout(sixByOneKm({ recoverySeconds: 300 }), { title: "6x1km threshold" }));
  const changedCooldown = getThresholdAnalysisMetrics(workout(sixByOneKm({ cooldownSeconds: 1200 }), { title: "6x1km threshold" }));

  assert.equal(changedWarmup.avgWorkPace, base.avgWorkPace);
  assert.equal(changedRecovery.avgWorkPace, base.avgWorkPace);
  assert.equal(changedCooldown.avgWorkPace, base.avgWorkPace);
  assert.equal(changedWarmup.fastestPace, base.fastestPace);
  assert.equal(changedRecovery.slowestPace, base.slowestPace);
  assert.equal(changedCooldown.decayPct, base.decayPct);
  assert.equal(changedRecovery.avgWorkHr, base.avgWorkHr);
}

{
  const intervals = [];
  for (let rep = 0; rep < 18; rep += 1) {
    intervals.push(lap((rep * 2) + 1, 400, 92));
    intervals.push(lap((rep * 2) + 2, 120, 60));
  }
  const vo2Workout = workout(intervals, { title: "Vo2 max intervallen - 18x400m R:1'", workoutType: "run" });
  const route = getWorkoutAnalysisRoute(vo2Workout);
  const metrics = getVo2AnalysisMetrics(vo2Workout, route);

  assert.equal(route.analysisRoute, "vo2_distance_repeats");
  assert.equal(route.workDistance, 400);
  assert.equal(route.reps, 18);
  assert.equal(metrics.reps, 18);
}

{
  const intervals = [lap(1, 1000, 340), lap(2, 250, 180)];
  for (let rep = 0; rep < 6; rep += 1) {
    intervals.push(lap((rep * 2) + 3, 1000, rep === 5 ? 240 : 224 + rep));
    if (rep < 5) intervals.push(lap((rep * 2) + 4, 250, 180));
  }
  const vo2Workout = workout(intervals, { title: "Vo2 max intervallen", workoutType: "run" });
  const route = getWorkoutAnalysisRoute(vo2Workout);

  assert.equal(route.workDistance, 1000);
  assert.equal(route.reps, 6);
  assert.equal(route.analysisRoute, "vo2_distance_repeats");
}

console.log("thresholdMetrics tests passed");

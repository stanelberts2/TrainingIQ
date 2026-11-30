import assert from "node:assert/strict";
import { getWorkoutAnalysisRoute } from "../data/analysisRouting.js";
import { getVo2AnalysisMetrics } from "../data/vo2Metrics.js";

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
    id: "vo2-metrics-test",
    sport: "running",
    title: "Vo2 max intervallen - 18x400m R:1'",
    workoutType: "run",
    durationMin: 60,
    distanceKm: 10,
    avgHr: 145,
    maxHr: 180,
    intervals,
    rawPayload: { reviewContext: {} },
    ...overrides,
  };
}

function eighteenByFourHundred({ warmupSeconds = 600, recoverySeconds = 60, cooldownSeconds = 360 } = {}) {
  const intervals = [lap(1, 1500, warmupSeconds, { avgHr: 110 })];
  for (let rep = 0; rep < 18; rep += 1) {
    intervals.push(lap((rep * 2) + 2, 400, rep < 6 ? 92 : rep < 12 ? 94 : 96, { avgHr: rep < 9 ? 166 : 170 }));
    if (rep < 17) intervals.push(lap((rep * 2) + 3, 120, recoverySeconds, { avgHr: 128 }));
  }
  intervals.push(lap(37, 900, cooldownSeconds, { avgHr: 118 }));
  return intervals;
}

{
  const route = getWorkoutAnalysisRoute(workout(eighteenByFourHundred()));
  const metrics = getVo2AnalysisMetrics(workout(eighteenByFourHundred()), route);

  assert.equal(route.analysisRoute, "vo2_distance_repeats");
  assert.equal(route.workDistance, 400);
  assert.equal(route.reps, 18);
  assert.equal(metrics.reps, 18);
  assert.equal(Math.round(metrics.avgWorkPace), 235);
  assert.equal(metrics.fastestPace, 230);
  assert.equal(metrics.slowestPace, 240);
  assert.equal(Math.round(metrics.avgWorkHr), 168);
  assert.equal(Math.round(metrics.decayPct * 10) / 10, 4.3);
  assert.equal(metrics.recoveryCount, 17);
  assert.equal(metrics.avgRecoveryDuration, 60);
}

{
  const base = getVo2AnalysisMetrics(workout(eighteenByFourHundred()));
  const changedWarmup = getVo2AnalysisMetrics(workout(eighteenByFourHundred({ warmupSeconds: 1200 })));
  const changedRecovery = getVo2AnalysisMetrics(workout(eighteenByFourHundred({ recoverySeconds: 180 })));
  const changedCooldown = getVo2AnalysisMetrics(workout(eighteenByFourHundred({ cooldownSeconds: 1200 })));

  assert.equal(changedWarmup.avgWorkPace, base.avgWorkPace);
  assert.equal(changedRecovery.avgWorkPace, base.avgWorkPace);
  assert.equal(changedCooldown.avgWorkPace, base.avgWorkPace);
  assert.equal(changedRecovery.fastestPace, base.fastestPace);
  assert.equal(changedCooldown.slowestPace, base.slowestPace);
  assert.equal(changedWarmup.decayPct, base.decayPct);
  assert.equal(changedRecovery.avgWorkHr, base.avgWorkHr);
}

{
  const intervals = [lap(1, 1000, 340), lap(2, 250, 180)];
  for (let rep = 0; rep < 6; rep += 1) {
    intervals.push(lap((rep * 2) + 3, 1000, rep === 5 ? 240 : 224 + rep));
    if (rep < 5) intervals.push(lap((rep * 2) + 4, 250, 180));
  }
  const route = getWorkoutAnalysisRoute(workout(intervals, { title: "Vo2 max intervallen" }));
  const metrics = getVo2AnalysisMetrics(workout(intervals, { title: "Vo2 max intervallen" }), route);

  assert.equal(route.workDistance, 1000);
  assert.equal(route.reps, 6);
  assert.equal(route.analysisRoute, "vo2_distance_repeats");
  assert.equal(metrics.reps, 6);
}

console.log("vo2Metrics tests passed");

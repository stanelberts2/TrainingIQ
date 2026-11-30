import assert from "node:assert/strict";
import { getIntervalPeriodProgress } from "../data/intervalPeriodProgress.js";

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
  return lap(index, 150, durationSeconds, { lapRole: "recovery", avgHr: 135, maxHr: 150 });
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
    rawPayload: { reviewContext: { trainingGoal: workoutType } },
  };
}

function distanceRepeats(id, date, reps = 6, distanceMeters = 1000, pace = 240, workoutType = "threshold", hr = 168, decayPct = 0) {
  const p = decayPct / 100;
  const paceDelta = p ? (p * pace) / (1 + (p / 2)) : 0;
  const firstPace = pace - (paceDelta / 2);
  const lastPace = pace + (paceDelta / 2);
  const paces = reps >= 6
    ? [firstPace, firstPace, pace, pace, lastPace, lastPace]
    : Array.from({ length: reps }, () => pace);
  const intervals = [];
  paces.slice(0, reps).forEach((repPace, index) => {
    intervals.push(lap((index * 2) + 1, distanceMeters, repPace * (distanceMeters / 1000), { avgHr: hr }));
    if (index < reps - 1) intervals.push(recovery((index * 2) + 2));
  });
  return workout({
    id,
    date,
    title: `${reps}x${distanceMeters} ${workoutType}`,
    workoutType,
    intervals,
  });
}

function timeRepeats(id, date, reps, durationSeconds, workoutType = "threshold", hr = 168) {
  const intervals = [];
  for (let index = 0; index < reps; index += 1) {
    intervals.push(lap((index * 2) + 1, 2300, durationSeconds, { avgHr: hr }));
    if (index < reps - 1) intervals.push(recovery((index * 2) + 2));
  }
  return workout({
    id,
    date,
    title: `${reps}x${durationSeconds / 60} min threshold`,
    workoutType,
    intervals,
  });
}

{
  const selected = distanceRepeats("s", "2026-08-20", 6, 1000, 230, "vo2", 173, 4);
  const workouts = [
    distanceRepeats("h1", "2026-03-01", 6, 1000, 240, "vo2", 168, 2),
    distanceRepeats("h2", "2026-04-01", 6, 1000, 238, "vo2", 169, 2),
    distanceRepeats("h3", "2026-05-01", 6, 1000, 236, "vo2", 170, 3),
    distanceRepeats("h4", "2026-06-01", 6, 1000, 234, "vo2", 171, 3),
    distanceRepeats("h5", "2026-07-01", 6, 1000, 232, "vo2", 172, 4),
    selected,
  ];
  const result = getIntervalPeriodProgress(selected, workouts);
  assert.equal(result.status, "comparable");
  assert.deepEqual(result.groups.baseline.workoutIds, ["h1", "h2", "h3"]);
  assert.deepEqual(result.groups.recent.workoutIds, ["h4", "h5", "s"]);
  assert.equal(new Set([...result.groups.baseline.workoutIds, ...result.groups.recent.workoutIds]).size, 6);
}

{
  const selected = distanceRepeats("s", "2026-08-20", 6, 1000, 230, "vo2");
  const result = getIntervalPeriodProgress(selected, [
    distanceRepeats("h1", "2026-03-01", 6, 1000, 240, "vo2"),
    distanceRepeats("h2", "2026-04-01", 6, 1000, 238, "vo2"),
    distanceRepeats("middle", "2026-05-01", 6, 1000, 236, "vo2"),
    distanceRepeats("h3", "2026-06-01", 6, 1000, 234, "vo2"),
    selected,
  ]);
  assert.equal(result.status, "comparable");
  assert.deepEqual(result.groups.baseline.workoutIds, ["h1", "h2"]);
  assert.deepEqual(result.groups.recent.workoutIds, ["h3", "s"]);
  assert.equal(result.sessions.some((session) => session.id === "middle"), true);
}

{
  const selected = distanceRepeats("s", "2026-08-20", 6, 1000, 230, "vo2");
  const result = getIntervalPeriodProgress(selected, [
    distanceRepeats("h1", "2026-03-01", 6, 1000, 240, "vo2"),
    distanceRepeats("h2", "2026-04-01", 6, 1000, 238, "vo2"),
    distanceRepeats("h3", "2026-05-01", 6, 1000, 234, "vo2"),
    selected,
  ]);
  assert.equal(result.status, "limited_data");
  assert.deepEqual(result.groups.baseline.workoutIds, ["h1", "h2"]);
  assert.deepEqual(result.groups.recent.workoutIds, ["h3", "s"]);
}

{
  const selected = distanceRepeats("s", "2026-08-20", 6, 1000, 230, "vo2");
  const result = getIntervalPeriodProgress(selected, [
    distanceRepeats("h1", "2026-04-01", 6, 1000, 240, "vo2"),
    distanceRepeats("middle", "2026-05-01", 6, 1000, 238, "vo2"),
    selected,
  ]);
  assert.equal(result.status, "limited_data");
  assert.deepEqual(result.groups.baseline.workoutIds, ["h1"]);
  assert.deepEqual(result.groups.recent.workoutIds, ["s"]);
}

{
  const selected = distanceRepeats("s", "2026-08-20", 6, 1000, 230, "vo2");
  const result = getIntervalPeriodProgress(selected, [
    distanceRepeats("h1", "2026-04-01", 6, 1000, 240, "vo2"),
    selected,
  ]);
  assert.equal(result.status, "insufficient_data");
  assert.deepEqual(result.groups.baseline.workoutIds, []);
  assert.deepEqual(result.groups.recent.workoutIds, []);
}

{
  const selected = distanceRepeats("s", "2026-08-20", 6, 1000, 230, "threshold");
  const result = getIntervalPeriodProgress(selected, [
    distanceRepeats("h1", "2026-03-01", 6, 1000, 240, "threshold"),
    distanceRepeats("similar", "2026-04-01", 5, 1000, 238, "threshold"),
    distanceRepeats("h2", "2026-05-01", 6, 1000, 236, "threshold"),
    selected,
  ]);
  assert.deepEqual(result.sessions.map((session) => session.id), ["h1", "h2", "s"]);
  assert.equal(result.sessions.some((session) => session.id === "similar"), false);
}

{
  const selected = distanceRepeats("s", "2026-08-20", 6, 1000, 230, "vo2", 173, 4);
  const noHr1 = distanceRepeats("h1", "2026-03-01", 6, 1000, 240, "vo2", 0, 2);
  noHr1.intervals = noHr1.intervals.map((interval) => interval.lapRole === "work" ? { ...interval, avgHr: null } : interval);
  const noHr2 = distanceRepeats("h2", "2026-04-01", 6, 1000, 238, "vo2", 0, 3);
  noHr2.intervals = noHr2.intervals.map((interval) => interval.lapRole === "work" ? { ...interval, avgHr: null } : interval);
  const result = getIntervalPeriodProgress(selected, [
    noHr1,
    noHr2,
    distanceRepeats("h3", "2026-05-01", 6, 1000, 236, "vo2", 170, 3),
    selected,
  ]);
  assert.equal(result.metrics.avgWorkPace.status, "available");
  assert.equal(result.metrics.paceDecay.status, "available");
  assert.equal(result.metrics.avgWorkHr.status, "unavailable");
  assert.equal(result.metrics.avgWorkHr.baselineSampleCount, 0);
  assert.equal(result.metrics.avgWorkHr.recentSampleCount, 2);
}

{
  const selected = timeRepeats("s", "2026-08-20", 2, 600);
  const result = getIntervalPeriodProgress(selected, [
    timeRepeats("h1", "2026-03-01", 2, 600),
    timeRepeats("h2", "2026-04-01", 2, 600),
    timeRepeats("future", "2026-08-21", 2, 600),
    timeRepeats("different", "2026-05-01", 5, 480),
    selected,
  ]);
  assert.deepEqual(result.sessions.map((session) => session.id), ["h1", "h2", "s"]);
  assert.equal(result.sessions.some((session) => session.id === "future"), false);
  assert.equal(result.sessions.some((session) => session.id === "different"), false);
}

console.log("intervalPeriodProgress tests passed");

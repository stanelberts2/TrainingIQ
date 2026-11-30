import { test } from "node:test";
import assert from "node:assert/strict";
import { getIntervalProgress } from "../data/intervalProgress.js";
import { getIntervalPeriodProgress } from "../data/intervalPeriodProgress.js";
import { getHistoricalComparableWorkouts } from "../data/historicalComparableWorkouts.js";
import { getWorkoutComparability } from "../data/workoutComparability.js";

function session(id, date, family, pace = 240, hr = 168, recovery = 120) {
  const intervals = [];
  for (let rep = 0; rep < 6; rep++) {
    intervals.push({ durationSeconds: pace, distanceMeters: 1000, avgHr: hr });
    if (rep < 5) intervals.push({ durationSeconds: recovery, distanceMeters: 100, avgHr: 130 });
  }
  intervals.forEach((lap, i) => {
    lap.intervalIndex = i + 1;
    lap.rawPayload = { analysisLapSource: "strava", stravaLapId: String(i) };
  });
  return { id, date, title: `${family} intervals`, sport: "running", workoutType: family,
    durationMin: 60, distanceKm: 10, intervals,
    rawPayload: { reviewContext: { trainingGoal: family } } };
}

for (const family of ["vo2", "threshold"]) {
  test(`${family}: small and large pace deltas remain factual, without mutating input`, () => {
    const basePace = family === "threshold" ? 270 : 240;
    const baseline = session("b", "2026-07-01", family, basePace);
    const original = structuredClone(baseline);
    const deltas = [0, -0.25, 0.25, 30, -30];
    const actual = deltas.map((delta) => {
      const selected = session("s", "2026-08-20", family, basePace + delta);
      const result = getIntervalProgress(selected, [baseline]);
      assert.equal(result.status, "limited_data");
      return result.metrics.avgWorkPace.deltaSecPerKm;
    });
    assert.deepEqual(baseline, original);
    assert.deepEqual(actual, deltas);
  });

  test(`${family}: missing historical HR does not dilute the remaining HR sample`, () => {
    const pace = family === "threshold" ? 270 : 240;
    const selected = session("s", "2026-08-20", family, pace, 175);
    const result = getIntervalProgress(selected, [
      session("missing", "2026-08-01", family, pace, null),
      session("valid", "2026-07-01", family, pace, 165),
    ]);
    assert.equal(result.metrics.avgWorkHr.baselineBpm, 165);
    assert.equal(result.metrics.avgWorkHr.historicalSampleCount, 1);
    assert.equal(result.metrics.avgWorkHr.deltaBpm, 10);
    assert.equal(result.debug.baselineWorkouts[0].workLapsWithAvgHr, 0);
    assert.equal(result.debug.baselineWorkouts[0].avgWorkHr, null);
  });
}

test("deduplication uses corrected last record and does not mutate caller order", () => {
  const selected = session("s", "2026-08-20", "vo2");
  const old = session("b", "2026-07-01", "vo2", 270);
  const corrected = session("b", "2026-07-01", "vo2", 240);
  const inputs = [old, corrected];
  const before = structuredClone(inputs);
  const result = getIntervalProgress(selected, inputs);
  assert.equal(result.historical.baselineSessionsUsed, 1);
  assert.equal(result.metrics.avgWorkPace.baselineSecPerKm, 240);
  assert.deepEqual(inputs, before);
  assert.equal(getHistoricalComparableWorkouts(selected, inputs).counts.checked, 1);
});

test("comparability is symmetric and repeatable for recovery differences; report unresolved policy", (t) => {
  const a = session("a", "2026-07-01", "vo2", 240, 168, 120);
  const b = session("b", "2026-08-20", "vo2", 240, 168, 180);
  const before = structuredClone([a, b]);
  const ab = getWorkoutComparability(a, b);
  assert.equal(ab.level, getWorkoutComparability(b, a).level);
  assert.deepEqual(ab, getWorkoutComparability(a, b));
  assert.deepEqual([a, b], before);
  // This diagnostic is not an assertion that different recovery is scientifically comparable.
  t.diagnostic(`120s versus 180s recovery: ${ab.level}; recovery policy is not implemented`);
});

test("period output retains opposing session paces even when their mean cancels", (t) => {
  const workouts = [240, 240, 240, 210, 240, 270].map((pace, i) =>
    session(String(i), `2026-08-0${i + 1}`, "vo2", pace));
  const result = getIntervalPeriodProgress(workouts[5], workouts);
  assert.equal(result.metrics.avgWorkPace.deltaSecPerKm, 0);
  assert.deepEqual(result.sessions.slice(-3).map((s) => s.avgWorkPace), [210, 240, 270]);
  assert.deepEqual(result.groups.recent.workoutIds, ["3", "4", "5"]);
  t.diagnostic("Zero group delta does not establish stability; no conflict inference exists here");
});

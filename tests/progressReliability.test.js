import { test } from "node:test";
import assert from "node:assert/strict";
import { getIntervalProgress } from "../data/intervalProgress.js";
import { getIntervalPeriodProgress } from "../data/intervalPeriodProgress.js";
import { getWorkoutComparability } from "../data/workoutComparability.js";
import { getVo2AnalysisMetrics } from "../data/vo2Metrics.js";
import { getThresholdAnalysisMetrics } from "../data/thresholdMetrics.js";
import { getZ2PeriodProgress } from "../data/z2PeriodProgress.js";
import { getHistoricalComparableWorkouts } from "../data/historicalComparableWorkouts.js";

function workout(id, date, family, { reps = 6, distance = 1000, pace = family === "threshold" ? 270 : 240, hr = 168 } = {}) {
  const intervals = [];
  for (let rep = 0; rep < reps; rep++) {
    intervals.push({ durationSeconds: pace * distance / 1000, distanceMeters: distance, avgHr: hr, lapRole: "work" });
    if (rep < reps - 1) intervals.push({ durationSeconds: 120, distanceMeters: 100, avgHr: 130, lapRole: "recovery" });
  }
  intervals.forEach((lap, index) => {
    lap.intervalIndex = index + 1;
    lap.rawPayload = { analysisLapSource: "intervals_icu_manual", sourceKind: "intervals_icu_manual", manualDetection: "explicit" };
  });
  return { id, date, title: `${family} ${reps}x${distance}`, sport: "running", workoutType: family,
    durationMin: 60, distanceKm: 10, intervals, rawPayload: { reviewContext: { trainingGoal: family } } };
}

test("analysis date and inclusive 183-day boundary are independent of timezone", () => {
  const originalTimezone = process.env.TZ;
  try {
    for (const timezone of ["UTC", "Europe/Brussels", "America/Los_Angeles"]) {
      process.env.TZ = timezone;
      const selected = workout("s", "2026-08-20", "vo2");
      const first = workout("boundary", "2026-02-18", "vo2");
      const old = workout("too-old", "2026-02-17", "vo2");
      const future = workout("future", "2026-08-21", "vo2");
      const period = getIntervalPeriodProgress(selected, [selected, first, old, future]);
      assert.deepEqual(period.period, { startDate: "2026-02-18", endDate: "2026-08-20", lookbackDays: 183 });
      assert.deepEqual(period.sessions.map((s) => s.id), ["boundary", "s"]);
      assert.deepEqual(getHistoricalComparableWorkouts(selected, [first, old, future]).all.map((s) => s.id), ["boundary"]);
      const z2 = { ...selected, workoutType: "z2", title: "Z2 easy run", intervals: [], avgHr: 140, rawPayload: {} };
      assert.deepEqual(getZ2PeriodProgress(z2, [z2]).period, period.period);
    }
  } finally {
    if (originalTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimezone;
  }
});

for (const family of ["vo2", "threshold"]) {
  const metrics = family === "vo2" ? getVo2AnalysisMetrics : getThresholdAnalysisMetrics;
  for (const [label, pace, expectedDelta] of [["faster", 234, -6], ["stable", 240, 0], ["slower", 246, 6]]) {
    test(`${family}: ${label} identical-structure sessions retain factual pace delta`, () => {
      const history = [1, 2, 3].map((n) => workout(`h${n}`, `2026-07-0${n}`, family));
      const selected = workout("selected", "2026-08-20", family, { pace: pace + (family === "threshold" ? 30 : 0) });
      const before = metrics(selected);
      const result = getIntervalProgress(selected, history);
      assert.equal(result.metrics.avgWorkPace.deltaSecPerKm, expectedDelta);
      assert.deepEqual(metrics(selected), before);
    });
  }
  test(`${family}: lower HR is a separate metric, not an inferred performance claim`, () => {
    const selected = workout("s", "2026-08-20", family, { hr: 162 });
    const result = getIntervalProgress(selected, [workout("h", "2026-08-01", family)]);
    assert.equal(result.metrics.avgWorkPace.deltaSecPerKm, 0);
    assert.equal(result.metrics.avgWorkHr.deltaBpm, -6);
    assert.equal(result.status, "limited_data");
  });
  test(`${family}: more reps are similar, different distance is none`, () => {
    const selected = workout("s", "2026-08-20", family);
    const fewer = workout("h", "2026-08-01", family, { reps: 5 });
    assert.equal(getWorkoutComparability(selected, fewer).level, "similar");
    assert.equal(getIntervalProgress(selected, [fewer]).historical.availableExact, 0);
    assert.equal(getWorkoutComparability(selected, workout("other", "2026-08-01", family, { distance: 400 })).level, "none");
  });
  test(`${family}: duplicate historical ID cannot increase evidence count`, () => {
    const selected = workout("s", "2026-08-20", family);
    const historical = workout("h", "2026-08-01", family);
    const result = getIntervalProgress(selected, [historical, structuredClone(historical), historical]);
    assert.equal(result.historical.availableExact, 1);
    assert.equal(result.historical.baselineSessionsUsed, 1);
    assert.equal(result.metrics.avgWorkPace.historicalSampleCount, 1);
    assert.equal(result.status, "limited_data");
  });
  test(`${family}: insufficient work reps have missing decay, never zero`, () => {
    const sessions = [1, 2, 3, 4].map((n) => workout(`h${n}`, `2026-08-0${n}`, family, { reps: 2 }));
    assert.equal(metrics(sessions[0]).decayPct, null);
    const single = getIntervalProgress(sessions[3], sessions);
    assert.equal(single.metrics.paceDecay.status, "unavailable");
    const period = getIntervalPeriodProgress(sessions[3], sessions);
    assert.equal(period.metrics.paceDecay.status, "unavailable");
    assert.equal(period.metrics.paceDecay.baselineSampleCount, 0);
    assert.equal(period.metrics.paceDecay.recentSampleCount, 0);
    assert.equal(period.sessions.every((session) => session.paceDecay === null), true);
  });
  test(`${family}: real zero decay remains a valid sample`, () => {
    const sessions = [1, 2, 3, 4].map((n) => workout(`h${n}`, `2026-08-0${n}`, family));
    const result = getIntervalPeriodProgress(sessions[3], sessions);
    assert.equal(result.metrics.paceDecay.status, "available");
    assert.equal(result.metrics.paceDecay.baselinePercent, 0);
    assert.equal(result.metrics.paceDecay.baselineSampleCount, 2);
    assert.equal(result.metrics.paceDecay.recentSampleCount, 2);
  });
}

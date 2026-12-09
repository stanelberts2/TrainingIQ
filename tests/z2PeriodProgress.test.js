import { readFile } from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import { getZ2PeriodProgress } from "../data/z2PeriodProgress.js";

function z2Run(id, date, durationMin, paceSecPerKm = 330, avgHr = 140, overrides = {}) {
  return {
    id,
    date,
    sport: "running",
    title: "Z2 run",
    workoutType: "z2",
    durationMin,
    distanceKm: (durationMin * 60) / paceSecPerKm,
    avgHr,
    maxHr: avgHr + 10,
    intervals: [],
    rawPayload: { reviewContext: { trainingGoal: "z2" } },
    ...overrides,
  };
}

function thresholdRun(id, date, durationMin = 60) {
  return z2Run(id, date, durationMin, 300, 165, {
    title: "Threshold run",
    workoutType: "threshold",
    rawPayload: { reviewContext: { trainingGoal: "threshold" } },
  });
}

function z2RunWithLaps(id, date, durationMin = 60) {
  return z2Run(id, date, durationMin, 330, 140, {
    intervals: Array.from({ length: 10 }, (_, index) => ({
      intervalIndex: index + 1,
      name: `Lap ${index + 1}`,
      durationSeconds: durationMin * 6,
      distanceMeters: 1000,
      avgHr: index < 5 ? 138 : 142,
      rawPayload: {
        analysisLapSource: "strava",
        stravaLapId: `${id}-${index + 1}`,
      },
    })),
  });
}

function z2RunWithDecoupling(id, date, decouplingPct, durationMin = 60, paceSecPerKm = 330, avgHr = 140) {
  const firstHalfDistance = 5000;
  const secondHalfDistance = firstHalfDistance * (1 - (decouplingPct / 100));
  return z2Run(id, date, durationMin, paceSecPerKm, avgHr, {
    intervals: Array.from({ length: 10 }, (_, index) => ({
      intervalIndex: index + 1,
      name: `Lap ${index + 1}`,
      durationSeconds: durationMin * 6,
      distanceMeters: index < 5 ? firstHalfDistance / 5 : secondHalfDistance / 5,
      avgHr,
      rawPayload: {
        analysisLapSource: "strava",
        stravaLapId: `${id}-${index + 1}`,
      },
    })),
  });
}

{
  const selected = z2Run("selected", "2026-08-20", 60);
  const result = getZ2PeriodProgress(selected, [
    z2Run("too-short", "2026-04-01", 47),
    z2Run("lower-bound", "2026-04-02", 48),
    z2Run("same-duration", "2026-04-03", 60),
    z2Run("upper-bound", "2026-04-04", 72),
    z2Run("too-long", "2026-04-05", 73),
    selected,
  ]);
  assert.deepEqual(result.sessions.map((session) => session.id), ["lower-bound", "same-duration", "upper-bound", "selected"]);
  assert.equal(Math.round(result.durationComparison.minDurationSec), 2880);
  assert.equal(Math.round(result.durationComparison.maxDurationSec), 4320);
}

{
  const selected = z2Run("selected", "2026-08-20", 60);
  const result = getZ2PeriodProgress(selected, [
    thresholdRun("threshold", "2026-04-01", 60),
    z2Run("bike", "2026-04-02", 60, 330, 140, { sport: "cycling", title: "Z2 bike" }),
    z2Run("z2", "2026-04-03", 60),
    selected,
  ]);
  assert.deepEqual(result.sessions.map((session) => session.id), ["z2", "selected"]);
}

{
  const selected = z2Run("selected", "2026-08-20", 60);
  const result = getZ2PeriodProgress(selected, [
    z2Run("h1", "2026-03-01", 60, 340, 142),
    z2Run("h2", "2026-04-01", 60, 338, 141),
    z2Run("h3", "2026-05-01", 60, 336, 140),
    z2Run("h4", "2026-06-01", 60, 334, 139),
    z2Run("h5", "2026-07-01", 60, 332, 138),
    selected,
  ]);
  assert.equal(result.status, "comparable");
  assert.deepEqual(result.groups.baseline.workoutIds, ["h1", "h2", "h3"]);
  assert.deepEqual(result.groups.recent.workoutIds, ["h4", "h5", "selected"]);
}

{
  const selected = z2Run("selected", "2026-08-20", 60);
  const result = getZ2PeriodProgress(selected, [
    z2Run("h1", "2026-04-01", 60),
    z2Run("middle", "2026-05-01", 60),
    selected,
  ]);
  assert.equal(result.status, "limited_data");
  assert.deepEqual(result.groups.baseline.workoutIds, ["h1"]);
  assert.deepEqual(result.groups.recent.workoutIds, ["selected"]);
}

{
  const selected = z2Run("selected", "2026-08-20", 60);
  const result = getZ2PeriodProgress(selected, [
    z2Run("h1", "2026-04-01", 60),
    selected,
  ]);
  assert.equal(result.status, "insufficient_data");
  assert.deepEqual(result.groups.baseline.workoutIds, []);
  assert.deepEqual(result.groups.recent.workoutIds, []);
}

{
  const selected = z2Run("selected", "2026-08-20", 60);
  const result = getZ2PeriodProgress(selected, [
    z2Run("h1", "2026-04-01", 60, 340, 142),
    z2Run("h2", "2026-05-01", 60, 336, 141),
    selected,
  ]);
  assert.equal(result.metrics.avgPace.status, "available");
  assert.equal(result.metrics.avgHr.status, "available");
  assert.equal(result.metrics.efficiency.status, "available");
  assert.equal(result.metrics.decoupling.status, "unavailable");
}

{
  const selected = z2Run("selected", "2026-08-20", 60, 310, 150);
  const result = getZ2PeriodProgress(selected, [
    z2Run("h1", "2026-04-01", 60, 330, 140),
    z2Run("h2", "2026-05-01", 60, 328, 141),
    selected,
  ]);
  assert.equal(result.metrics.avgPace.deltaSecPerKm < 0, true);
  assert.equal(result.metrics.avgHr.deltaBpm > 0, true);
  assert.equal("improved" in result.metrics.avgPace, false);
  assert.equal("improved" in result.metrics.efficiency, false);
}

{
  const selected = z2Run("selected", "2026-08-20", 60);
  const result = getZ2PeriodProgress(selected, [
    z2Run("h1", "2026-04-01", 60),
    z2Run("future", "2026-08-21", 60),
    selected,
  ]);
  assert.deepEqual(result.sessions.map((session) => session.id), ["h1", "selected"]);
}

{
  const selected = z2RunWithLaps("selected", "2026-08-20", 60);
  const result = getZ2PeriodProgress(selected, [
    z2RunWithLaps("h1", "2026-04-01", 60),
    z2RunWithLaps("h2", "2026-05-01", 60),
    selected,
  ]);
  const selectedSession = result.sessions.find((session) => session.id === "selected");
  assert.equal(selectedSession.decouplingDebug.source, "laps");
  assert.equal(selectedSession.decouplingDebug.firstHalfValidPoints, 5);
  assert.equal(selectedSession.decouplingDebug.secondHalfValidPoints, 5);
  assert.equal(Number.isFinite(selectedSession.decouplingDebug.firstHalfEfficiency), true);
  assert.equal(Number.isFinite(selectedSession.decouplingDebug.secondHalfEfficiency), true);
  assert.equal(Number.isFinite(selectedSession.decouplingDebug.decouplingPct), true);
}

{
  const selected = z2RunWithDecoupling("selected", "2026-08-20", 4.438);
  const result = getZ2PeriodProgress(selected, [
    z2Run("b1", "2026-03-01", 60, 340, 142),
    z2Run("b2", "2026-04-01", 60, 338, 141),
    z2Run("b3", "2026-05-01", 60, 336, 140),
    z2RunWithDecoupling("r1", "2026-06-01", 4.625),
    z2RunWithDecoupling("r2", "2026-07-01", 5.578),
    selected,
  ]);
  assert.equal(result.metrics.decoupling.status, "unavailable");
  assert.equal(result.metrics.decoupling.baselineSampleCount, 0);
  assert.equal(result.metrics.decoupling.recentSampleCount, 3);
  assert.equal(Math.round(result.metrics.decoupling.recentPercent * 100) / 100, 4.88);
  assert.equal("deltaPercentagePoints" in result.metrics.decoupling, false);
}

{
  const selected = z2RunWithDecoupling("selected", "2026-08-20", 2);
  const result = getZ2PeriodProgress(selected, [
    z2RunWithDecoupling("b1", "2026-03-01", 0.5),
    z2Run("b2", "2026-04-01", 60, 338, 141),
    z2RunWithDecoupling("b3", "2026-05-01", 1.5),
    z2RunWithDecoupling("r1", "2026-06-01", 2),
    z2RunWithDecoupling("r2", "2026-07-01", 2),
    selected,
  ]);
  assert.equal(result.metrics.decoupling.status, "available");
  assert.equal(result.metrics.decoupling.baselineSampleCount, 2);
  assert.equal(Math.round(result.metrics.decoupling.baselinePercent * 10) / 10, 1.0);
}

{
  const selected = z2RunWithDecoupling("selected", "2026-08-20", 1);
  const result = getZ2PeriodProgress(selected, [
    z2RunWithDecoupling("b1", "2026-03-01", 0),
    z2Run("b2", "2026-04-01", 60, 338, 141),
    z2RunWithDecoupling("b3", "2026-05-01", 0),
    z2RunWithDecoupling("r1", "2026-06-01", 1),
    z2RunWithDecoupling("r2", "2026-07-01", 1),
    selected,
  ]);
  assert.equal(result.metrics.decoupling.status, "available");
  assert.equal(result.metrics.decoupling.baselineSampleCount, 2);
  assert.equal(result.metrics.decoupling.baselinePercent, 0);
  assert.equal(result.metrics.avgPace.status, "available");
  assert.equal(result.metrics.avgHr.status, "available");
  assert.equal(result.metrics.efficiency.status, "available");
}

{
  const unsupported = getZ2PeriodProgress(thresholdRun("selected", "2026-08-20", 60), []);
  assert.equal(unsupported.status, "unsupported");
}

console.log("z2PeriodProgress tests passed");

test("Analyse and workout detail use the same reference, candidates and Z2 period metrics", async () => {
  const appUrl = new URL("../app.js", import.meta.url);
  const source = await readFile(appUrl, "utf8");
  // Run the actual screen renderers without booting browser events or cloud sync.
  const app = source
    .replace(/(from )"(\.\/[^"]+)"/g, (_, prefix, path) => prefix + JSON.stringify(new URL(path, appUrl)))
    .replace("import { getZ2PeriodProgress }", "import { getZ2PeriodProgress as calculateZ2Progress }")
    .replace("workouts: loadStoredWorkouts()", "workouts: []")
    .replace(/\binit\(\);\s*$/, "export { state, els, renderZ2Analysis, renderWorkoutComparabilityDebug, calls };");
  const harness = `
    const document = { querySelector: () => ({}), querySelectorAll: () => [] };
    const calls = [];
    function getZ2PeriodProgress(reference, candidates) {
      const result = calculateZ2Progress(reference, candidates);
      calls.push({ reference, candidates, result });
      return result;
    }
  `;
  const { state, els, renderZ2Analysis, renderWorkoutComparabilityDebug, calls } =
    await import(`data:text/javascript;base64,${Buffer.from(harness + app).toString("base64")}`);

  const reference = z2RunWithDecoupling("reference", "2026-08-20", 2, 60, 300, 136);
  const candidates = [
    z2RunWithDecoupling("lower", "2026-02-18", 4, 48, 360, 142),
    z2Run("no-decoupling", "2026-03-02", 60, 330, 138),
    z2RunWithDecoupling("upper", "2026-08-01", 6, 72, 320, 140),
    reference,
    z2Run("too-old", "2026-02-17", 60),
    z2Run("too-short", "2026-06-01", 47),
    z2Run("too-long", "2026-06-02", 73),
    z2Run("after-reference", "2026-08-21", 60),
  ];
  state.workouts = candidates;
  state.selectedWorkoutId = reference.id;
  els.z2Analysis.querySelector = selector => selector === "[data-z2-reference-panel]" ? {open:true} : null;

  renderZ2Analysis();
  assert.match(els.z2Analysis.innerHTML, /data-z2-reference-panel open/);
  const detail = renderWorkoutComparabilityDebug(reference);
  assert.ok(detail.includes("Z2-periodevergelijking"));
  assert.ok(els.z2Analysis.innerHTML.includes(detail.trim()));
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.equal(call.reference, reference);
    assert.equal(call.candidates, candidates);
    const { groups, period, durationComparison, metrics, sessions } = call.result;
    assert.deepEqual(groups.baseline.workoutIds, ["lower", "no-decoupling"]);
    assert.deepEqual(groups.recent.workoutIds, ["upper", "reference"]);
    assert.deepEqual(period, { startDate: "2026-02-18", endDate: "2026-08-20", lookbackDays: 183 });
    assert.equal(durationComparison.minDurationSec, 2880);
    assert.equal(durationComparison.maxDurationSec, 4320);
    assert.deepEqual(sessions.map(({ id }) => id), ["lower", "no-decoupling", "upper", "reference"]);
    assert.equal(sessions[1].decouplingPct, null);
    assert.deepEqual(
      [metrics.avgPace.baselineSecPerKm, metrics.avgPace.recentSecPerKm].map(Math.round),
      [345, 310],
    );
    assert.deepEqual([metrics.avgHr.baselineBpm, metrics.avgHr.recentBpm], [140, 138]);
    assert.deepEqual(
      [metrics.decoupling.baselinePercent, metrics.decoupling.recentPercent].map(Math.round),
      [4, 4],
    );
    for (const metric of [metrics.avgPace, metrics.avgHr, metrics.efficiency]) {
      assert.deepEqual([metric.baselineSampleCount, metric.recentSampleCount], [2, 2]);
    }
    assert.deepEqual([metrics.decoupling.baselineSampleCount, metrics.decoupling.recentSampleCount], [1, 2]);
  }
  assert.deepEqual(calls[0].result, calls[1].result);
});

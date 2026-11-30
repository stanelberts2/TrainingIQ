import { test } from "node:test";
import assert from "node:assert/strict";
import { getCriticalSpeed } from "../data/criticalSpeed.js";
import { getCriticalSpeedEvidence } from "../data/criticalSpeedEvidence.js";
import { getMetricDefinition } from "../data/metricRegistry.js";

const point = (distanceMeters, durationSeconds, extra = {}) => ({ distanceMeters, durationSeconds, qualification: "field_test", ...extra });
const pair = [point(1200, 240), point(3000, 660)];
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test("two point CS, D prime and pace", () => {
  const r = getCriticalSpeed(pair);
  close(r.csMetersPerSecond, 1800 / 420);
  close(r.dPrimeMeters, 1200 - 1800 / 420 * 240);
  close(r.csPaceSecondsPerKm, 233.3333333333333);
  assert.equal(r.status, "limited_data");
  assert.equal(r.method, "two_point");
  assert.equal(r.sampleCount, 2);
  assert.equal(r.fit.rSquared, null);
});
test("three point regression and residual R squared", () => {
  const points = [point(1010, 200), point(1790, 400), point(2600, 600)];
  const r = getCriticalSpeed(points);
  close(r.fit.slope, 3.975);
  close(r.fit.intercept, 210);
  close(r.fit.rSquared, 1 - 150 / 1264200);
  assert.equal(r.method, "linear_regression");
  assert.equal(r.status, "available");
  assert.equal(r.sampleCount, 3);
  const perfect = getCriticalSpeed([point(1000, 200), point(1800, 400), point(2600, 600)]);
  close(perfect.fit.rSquared, 1);
  close(perfect.csPaceSecondsPerKm, 250);
});
test("zero or one point remains unavailable", () => {
  for (const input of [[], pair.slice(0, 1)]) {
    const r = getCriticalSpeed(input);
    assert.equal(r.status, "insufficient_data");
    for (const key of ["csMetersPerSecond", "csPaceSecondsPerKm", "dPrimeMeters"]) assert.equal(r[key], null);
  }
});
test("qualification is exact, never inferred", () => {
  for (const qualification of ["threshold_workout", "Race", "race ", null, undefined]) {
    const r = getCriticalSpeed([point(1200, 240, { qualification, title: "VO2 max 6x1000", workoutType: "race" })]);
    assert.equal(r.sampleCount, 0);
    assert.ok(r.performancesExcluded[0].reasons.includes("ineligible_qualification"));
  }
});
test("invalid values are excluded without coercion", () => {
  for (const value of [0, -1, NaN, Infinity, null, undefined, "240", ""]) {
    assert.equal(getCriticalSpeed([point(value, 240)]).sampleCount, 0);
    assert.equal(getCriticalSpeed([point(1200, value)]).sampleCount, 0);
  }
  assert.equal(getCriticalSpeed(null).status, "invalid");
});
test("exact duplicate identifiers and fallback tuple", () => {
  for (const input of [[pair[0], pair[0]], [point(1200, 240, { id: "a" }), point(1200, 240, { id: "a" })],
    [point(1200, 240, { id: "a", workoutId: "w" }), point(1200, 240, { id: "b", workoutId: "w" })]]) {
    const r = getCriticalSpeed(input);
    assert.equal(r.sampleCount, 1);
    assert.deepEqual(r.performancesExcluded[0].reasons, ["duplicate_performance"]);
  }
});
test("degenerate fits never return NaN or Infinity", () => {
  for (const input of [[point(1000, 240), point(1200, 240)], [point(1200, 240), point(1000, 600)],
    [point(1000, 200), point(1000, 400), point(1000, 600)], [point(1e308, 1), point(1, 1e308), point(2, 2)]]) {
    const r = getCriticalSpeed(input);
    assert.equal(r.status, "invalid");
    assert.equal(r.csMetersPerSecond, null);
    assert.ok(r.reasons.length);
    assert.deepEqual(r.fit, { slope: null, intercept: null, rSquared: null });
  }
});
test("registry metadata", () => {
  for (const [id, unit] of [["critical_speed", "m/s"], ["d_prime", "m"]]) {
    const d = getMetricDefinition(id);
    assert.equal(d.unit, unit);
    assert.equal(d.domain, "speed_duration");
    assert.equal(d.measurementType, "derived");
    assert.equal(d.formulaId, "critical_speed_2param");
    assert.equal(d.metricVersion, 1);
    assert.equal(d.tier, "B");
  }
});
test("evidence preserves model and provenance", () => {
  const original = structuredClone(pair);
  const r = getCriticalSpeed(pair);
  const rows = getCriticalSpeedEvidence(r);
  assert.deepEqual(rows.map((e) => e.metricId), ["critical_speed", "d_prime"]);
  close(rows[0].value, r.csMetersPerSecond);
  close(rows[1].value, r.dPrimeMeters);
  for (const e of rows) {
    assert.equal(e.measurementType, "derived");
    assert.equal(e.sourceFamily, "trainingiq");
    assert.equal(e.formulaId, "critical_speed_2param");
    assert.equal(e.metricVersion, 1);
    assert.equal(e.uncertainty, null);
  }
  assert.deepEqual(pair, original);
  assert.deepEqual(getCriticalSpeed(pair), r);
});
test("unavailable evidence is null", () => {
  for (const input of [[], [pair[0]], [point(1000, 240), point(1200, 240)]]) {
    for (const e of getCriticalSpeedEvidence(getCriticalSpeed(input))) {
      assert.equal(e.value, null);
      assert.equal(e.status, "unavailable");
    }
  }
});

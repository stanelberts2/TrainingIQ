import { test } from "node:test";
import assert from "node:assert/strict";
import { createExplicitPerformanceObservation as create, getWorkoutPerformanceObservations as extract, toCriticalSpeedInputs, getPerformanceObservationEvidence } from "../data/qualifiedPerformance.js";
import { getCriticalSpeed, CS_QUALIFICATIONS } from "../data/criticalSpeed.js";
import { PERFORMANCE_QUALIFICATIONS } from "../data/performanceQualification.js";

const race = { id: "race", sport: "running", workoutType: "race", title: "10K", date: "2026-08-20", durationSeconds: 2400, durationMin: 40, distanceKm: 10 };
const field = create({ distanceMeters: 3000, durationSeconds: 660, qualification: "field_test" });
test("race full observation", () => {
  const [p] = extract(race);
  assert.equal(p.qualification, "race"); assert.equal(p.maximality, "confirmed");
  assert.deepEqual(p.eligibleFor, { criticalSpeed: true, racePerformance: true });
  assert.equal(p.paceSecondsPerKm, 240); assert.equal(p.speedMetersPerSecond, 10000 / 2400);
});
test("field test", () => { assert.equal(field.maximality, "confirmed"); assert.deepEqual(field.eligibleFor, { criticalSpeed: true, racePerformance: false }); });
test("all out", () => { const p = create({ distanceMeters: 1200, durationSeconds: 240, qualification: "all_out_time_trial" }); assert.equal(p.maximality, "confirmed"); assert.equal(p.eligibleFor.criticalSpeed, true); });
test("credible best effort", () => { const p = create({ distanceMeters: 5000, durationSeconds: 1200, qualification: "credible_best_effort" }); assert.equal(p.maximality, "credible"); assert.deepEqual(p.eligibleFor, { criticalSpeed: true, racePerformance: false }); });
for (const [type, title] of [["vo2", "18x400 VO2"], ["threshold", "2x10 threshold"], ["z2", "60 min easy"]]) {
  test(`${type} has no performance observations`, () => {
    const result = extract({ ...race, workoutType: type, title, avgHr: 200 });
    assert.deepEqual(result, []); assert.deepEqual(toCriticalSpeedInputs(result), []);
  });
}
test("invalid and missing inputs", () => {
  for (const key of ["distanceMeters", "durationSeconds"]) for (const value of [null, undefined, 0, -1, NaN, Infinity, "240"]) {
    const p = create({ distanceMeters: 1200, durationSeconds: 240, qualification: "field_test", [key]: value });
    assert.equal(p.status, "invalid"); assert.equal(p[key], null); assert.equal(p.eligibleFor.criticalSpeed, false);
    assert.deepEqual(toCriticalSpeedInputs([p]), []);
  }
  assert.equal(create({ ...field, date: "2026-02-30" }).status, "invalid");
  assert.equal(create({ ...field, qualification: "Field_test" }).eligibleFor.criticalSpeed, false);
});
test("race evidence", () => {
  const [e] = getPerformanceObservationEvidence(extract(race)[0]);
  assert.equal(e.metricId, "race_time"); assert.equal(e.measurementType, "measured");
  assert.equal(e.sourceFamily, "race"); assert.equal(e.value, 2400); assert.equal(e.context.distanceMeters, 10000);
  assert.deepEqual(getPerformanceObservationEvidence(field), []);
});
test("CS adapter only qualified observations", () => {
  const inputs = toCriticalSpeedInputs([...extract(race), field, { workoutType: "vo2", distanceMeters: 1000, durationSeconds: 230 }]);
  assert.equal(inputs.length, 2); assert.equal(getCriticalSpeed(inputs).status, "limited_data");
  assert.strictEqual(CS_QUALIFICATIONS, PERFORMANCE_QUALIFICATIONS);
});
test("array API, immutable input and conservative race sources", () => {
  const snapshot = structuredClone(race);
  assert.equal(extract(race).length, 1); assert.deepEqual(race, snapshot);
  assert.deepEqual(extract({ ...race, workoutType: "run", title: "Rotterdam easy run" }), []);
  assert.deepEqual(extract({ ...race, durationSeconds: undefined }), []);
  const [p] = extract({ ...race, source: "strava", rawPayload: { strava_activity: { workout_type: 1, distance: 10000, moving_time: 2300, elapsed_time: 2400 } } });
  assert.equal(p.durationSeconds, 2400); assert.equal(p.source, "strava");
});

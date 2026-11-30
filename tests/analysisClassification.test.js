import assert from "node:assert/strict";
import { classifyWorkout, isEligibleZ2Bike, isEligibleZ2Run } from "../data/analysisClassification.js";

function workout(overrides = {}) {
  return {
    id: "test",
    sport: "running",
    title: "Z2 run",
    workoutType: "z2",
    durationMin: 60,
    distanceKm: 10,
    avgHr: 145,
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

function reasons(result) {
  return new Set(result.reasons);
}

{
  const result = classifyWorkout(workout());
  assert.equal(result.family, "z2");
  assert.equal(result.subtype, "run");
  assert.equal(result.eligible, true);
  assert.equal(result.comparableKey, "z2_run");
}

{
  const result = classifyWorkout(workout({ title: "Threshold run", workoutType: "threshold" }));
  assert.equal(result.eligible, false);
  assert.ok(reasons(result).has("threshold_detected"));
}

{
  const result = classifyWorkout(workout({ title: "VO2 max 4x4", workoutType: "vo2max" }));
  assert.equal(result.eligible, false);
  assert.ok(reasons(result).has("vo2_detected"));
}

{
  const result = classifyWorkout(workout({ sport: "hyrox", title: "Hyrox sesh", workoutType: "hyrox" }));
  assert.equal(result.eligible, false);
  assert.ok(reasons(result).has("wrong_training_type"));
}

{
  const result = classifyWorkout(workout({ sport: "cycling", title: "Z2 bike", workoutType: "z2" }));
  assert.equal(result.eligible, false);
  assert.ok(reasons(result).has("wrong_training_type"));
}

{
  const result = classifyWorkout(workout({
    title: "Namiddagloop",
    workoutType: "general",
    intervals: [{ intervalIndex: 1, effortGoal: "z2", durationSeconds: 600, avgHr: 140 }],
  }));
  assert.equal(result.family, null);
  assert.equal(result.eligible, false);
  assert.ok(reasons(result).has("wrong_training_type"));
}

{
  const result = classifyWorkout(workout({
    title: "Threshold over unders",
    workoutType: "threshold",
    rawPayload: { reviewContext: { overrideAnalysisFamily: "z2" } },
  }));
  assert.equal(result.family, "threshold");
  assert.equal(result.eligible, false);
  assert.ok(reasons(result).has("override_conflict"));
  assert.ok(reasons(result).has("threshold_detected"));
}

{
  const result = classifyWorkout(workout({ avgHr: 0 }));
  assert.equal(result.family, "z2");
  assert.equal(result.subtype, "run");
  assert.equal(result.eligible, false);
  assert.equal(result.dataQuality.hasHr, false);
  assert.ok(reasons(result).has("missing_hr"));
}

{
  const result = classifyWorkout(workout({
    rawPayload: { reviewContext: { excludeFromAnalysis: true } },
  }));
  assert.equal(result.eligible, false);
  assert.ok(reasons(result).has("manual_exclusion"));
}

{
  assert.equal(isEligibleZ2Run(workout({ title: "10k Easy run", workoutType: "run" })), true);
  assert.equal(isEligibleZ2Run(workout({ title: "Easy long run", workoutType: "run" })), true);
  assert.equal(isEligibleZ2Run(workout({ title: "Duurloop" })), false);
  assert.equal(isEligibleZ2Run(workout({ title: "Z2 VO2 max intervallen" })), false);
  assert.equal(isEligibleZ2Bike(workout({ sport: "cycling", title: "Easy Bike" })), true);
  assert.equal(isEligibleZ2Bike(workout({ sport: "cycling", title: "Easy Ride" })), false);
  assert.equal(isEligibleZ2Bike(workout({ sport: "cycling", title: "Z2 Bike intervals" })), false);
}

console.log("analysisClassification tests passed");

import assert from "node:assert/strict";
import { getWorkoutAnalysisRoute, ANALYSIS_ROUTES } from "../data/analysisRouting.js";
import { isEligibleZ2Run } from "../data/analysisClassification.js";

function lap(index, distanceMeters, durationSeconds, overrides = {}) {
  return {
    intervalIndex: index,
    name: `Lap ${index}`,
    lapRole: "work",
    distanceMeters,
    durationSeconds,
    avgHr: 155,
    rawPayload: {
      analysisLapSource: "intervals_icu_manual",
      sourceKind: "intervals_icu_manual",
      manualDetection: "explicit",
    },
    ...overrides,
  };
}

function recovery(index, durationSeconds = 60) {
  return lap(index, 120, durationSeconds, { lapRole: "recovery", avgHr: 130 });
}

function mislabelledWork(index, distanceMeters, durationSeconds) {
  return lap(index, distanceMeters, durationSeconds, { lapRole: "recovery" });
}

function workout(overrides = {}) {
  return {
    id: "route-test",
    sport: "running",
    title: "Z2 run",
    workoutType: "z2",
    durationMin: 60,
    distanceKm: 10,
    avgHr: 145,
    maxHr: 158,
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

{
  const route = getWorkoutAnalysisRoute(workout());
  assert.equal(route.analysisRoute, ANALYSIS_ROUTES.Z2_RUN);
  assert.equal(route.structure, "continuous");
  assert.equal(route.workDuration, null);
  assert.equal(route.workDistance, null);
  assert.equal(route.reps, 0);
}

{
  const intervals = Array.from({ length: 7 }, (_, index) => lap(index + 1, 1000, 360, {
    avgHr: 145,
    rawPayload: { analysisLapSource: "strava", stravaLapId: `z2-7k-${index + 1}` },
  }));
  const route = getWorkoutAnalysisRoute(workout({
    title: "7 km easy run",
    workoutType: "z2",
    durationMin: 42,
    distanceKm: 7,
    intervals,
    rawPayload: { reviewContext: { trainingGoal: "z2" } },
  }));
  assert.equal(route.family, "z2");
  assert.equal(route.subtype, "run");
  assert.equal(route.analysisRoute, ANALYSIS_ROUTES.Z2_RUN);
  assert.equal(route.structure, "continuous");
  assert.equal(route.workDuration, null);
  assert.equal(route.reps, 0);
}

{
  const intervals = Array.from({ length: 10 }, (_, index) => lap(index + 1, 1000, 360, {
    avgHr: 145,
    rawPayload: { analysisLapSource: "strava", stravaLapId: `z2-60-${index + 1}` },
  }));
  const route = getWorkoutAnalysisRoute(workout({
    title: "60' easy run",
    workoutType: "z2",
    durationMin: 60,
    distanceKm: 10,
    intervals,
    rawPayload: { reviewContext: { trainingGoal: "z2" } },
  }));
  assert.equal(route.analysisRoute, ANALYSIS_ROUTES.Z2_RUN);
  assert.equal(route.structure, "continuous");
  assert.equal(route.workDuration, null);
  assert.equal(route.reps, 0);
}

{
  const durations = [420, 318, 390, 355, 440, 330, 370];
  const intervals = durations.map((duration, index) => lap(index + 1, Math.round(duration * 2.8), duration, {
    avgHr: 145,
    rawPayload: { analysisLapSource: "strava", stravaLapId: `z2-var-${index + 1}` },
  }));
  const route = getWorkoutAnalysisRoute(workout({
    title: "Easy duurloop",
    workoutType: "z2",
    durationMin: Math.round(durations.reduce((sum, duration) => sum + duration, 0) / 60),
    distanceKm: 7,
    intervals,
    rawPayload: { reviewContext: { trainingGoal: "z2" } },
  }));
  assert.equal(route.analysisRoute, ANALYSIS_ROUTES.Z2_RUN);
  assert.equal(route.structure, "continuous");
}

{
  const intervals = [];
  for (let rep = 0; rep < 18; rep += 1) {
    intervals.push(mislabelledWork((rep * 2) + 1, 400, 92));
    intervals.push(recovery((rep * 2) + 2, 60));
  }
  const route = getWorkoutAnalysisRoute(workout({
    title: "Vo2 max intervallen - 18x400m R:1'",
    workoutType: "run",
    intervals,
  }));
  assert.equal(route.analysisRoute, ANALYSIS_ROUTES.VO2_DISTANCE_REPEATS);
  assert.equal(route.workDistance, 400);
  assert.equal(route.reps, 18);
  assert.equal(isEligibleZ2Run(workout({ title: "Vo2 max intervallen - 18x400m R:1'", intervals })), false);
}

{
  const intervals = [];
  for (let rep = 0; rep < 6; rep += 1) {
    intervals.push(mislabelledWork((rep * 2) + 1, 800, 190));
    intervals.push(recovery((rep * 2) + 2, 90));
  }
  const route = getWorkoutAnalysisRoute(workout({
    title: "6x800",
    workoutType: "run",
    intervals,
  }));
  assert.equal(route.analysisRoute, ANALYSIS_ROUTES.VO2_DISTANCE_REPEATS);
  assert.equal(route.workDistance, 800);
  assert.equal(route.reps, 6);
}

{
  const intervals = [];
  for (let rep = 0; rep < 6; rep += 1) {
    intervals.push(mislabelledWork((rep * 2) + 1, 1000, 260));
    intervals.push(recovery((rep * 2) + 2, 90));
  }
  const route = getWorkoutAnalysisRoute(workout({
    title: "6x1km threshold",
    workoutType: "threshold",
    intervals,
  }));
  assert.equal(route.analysisRoute, ANALYSIS_ROUTES.THRESHOLD_DISTANCE_REPEATS);
  assert.equal(route.workDistance, 1000);
  assert.equal(route.reps, 6);
}

{
  const intervals = [
    mislabelledWork(1, 1000, 340),
    recovery(2, 180),
  ];
  for (let rep = 0; rep < 6; rep += 1) {
    intervals.push(mislabelledWork((rep * 2) + 3, 1000, rep === 5 ? 240 : 224 + rep));
    if (rep < 5) intervals.push(recovery((rep * 2) + 4, 180));
  }
  const route = getWorkoutAnalysisRoute(workout({
    title: "Vo2 max intervallen",
    workoutType: "run",
    intervals,
  }));
  assert.equal(route.analysisRoute, ANALYSIS_ROUTES.VO2_DISTANCE_REPEATS);
  assert.equal(route.workDistance, 1000);
  assert.equal(route.reps, 6);
}

{
  const intervals = [];
  for (let rep = 0; rep < 3; rep += 1) {
    intervals.push(mislabelledWork((rep * 2) + 1, 2250, 600));
    intervals.push(recovery((rep * 2) + 2, 120));
  }
  const route = getWorkoutAnalysisRoute(workout({
    title: "3x10 min threshold",
    workoutType: "run",
    intervals,
  }));
  assert.equal(route.analysisRoute, ANALYSIS_ROUTES.THRESHOLD_TIME_REPEATS);
  assert.equal(route.workDuration, 600);
  assert.equal(route.reps, 3);
}

{
  const intervals = [
    lap(1, 1000, 383),
    lap(2, 5, 2),
    lap(3, 1000, 265),
    lap(4, 1000, 260),
    lap(5, 284, 74, { lapRole: "recovery" }),
    lap(6, 28, 120, { lapRole: "recovery" }),
    lap(7, 1000, 259),
    lap(8, 1000, 260),
    lap(9, 306, 80, { lapRole: "recovery" }),
  ];
  const route = getWorkoutAnalysisRoute(workout({
    title: "2x10 min threshold R:2 min",
    workoutType: "threshold",
    intervals,
  }));
  assert.equal(route.analysisRoute, ANALYSIS_ROUTES.THRESHOLD_TIME_REPEATS);
  assert.equal(route.structure, "time_repeats");
  assert.equal(route.workDuration, 600);
  assert.equal(route.reps, 2);
  assert.ok(route.reasons.includes("threshold_effort_bouts:599/599"));
}

{
  const intervals = [];
  for (let rep = 0; rep < 5; rep += 1) {
    intervals.push(lap((rep * 3) + 1, 1600, rep < 2 ? 424 : 430));
    intervals.push(lap((rep * 3) + 2, rep % 2 ? 190 : 210, rep % 2 ? 49 : 55, { lapRole: "recovery" }));
    if (rep < 4) intervals.push(lap((rep * 3) + 3, 35, 90, { lapRole: "recovery" }));
  }
  const route = getWorkoutAnalysisRoute(workout({
    title: "5x8 min threshold R:90 sec",
    workoutType: "threshold",
    intervals,
  }));
  assert.equal(route.analysisRoute, ANALYSIS_ROUTES.THRESHOLD_TIME_REPEATS);
  assert.equal(route.structure, "time_repeats");
  assert.equal(route.workDuration, 480);
  assert.equal(route.reps, 5);
}

{
  const route = getWorkoutAnalysisRoute(workout({
    title: "10 km race",
    workoutType: "race",
    distanceKm: 10,
    rawPayload: { reviewContext: { trainingGoal: "race" } },
  }));
  assert.equal(route.analysisRoute, ANALYSIS_ROUTES.RACE_RUN);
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
  const route = getWorkoutAnalysisRoute(workout({
    title: "Threshold over under",
    workoutType: "threshold",
    intervals,
  }));
  assert.equal(route.analysisRoute, ANALYSIS_ROUTES.THRESHOLD_OVER_UNDER);
  assert.equal(route.structure, "over_under");
}

{
  const intervals = [
    lap(1, 1000, 360),
    lap(2, 485, 120),
    lap(3, 360, 120),
    lap(4, 480, 120),
    lap(5, 350, 120),
    lap(6, 50, 180, { lapRole: "recovery" }),
    lap(7, 475, 120),
    lap(8, 355, 120),
    lap(9, 480, 120),
    lap(10, 350, 120),
    lap(11, 900, 360),
  ];
  const route = getWorkoutAnalysisRoute(workout({
    title: "Threshold under over intervals",
    workoutType: "threshold",
    intervals,
  }));
  assert.equal(route.analysisRoute, ANALYSIS_ROUTES.THRESHOLD_OVER_UNDER);
  assert.equal(route.structure, "over_under");
  assert.equal(route.recovery, 180);
}

// The approved Z2 heart-rate guard must reject sustained high lap HR until explicitly confirmed.
{
  const intervals = Array.from({length: 2}, (_, i) => lap(i+1, 1000, 360, {
    avgHr: 155, rawPayload: {analysisLapSource:"strava",stravaLapId:"high-"+i}
  }));
  const high = workout({title:"Easy run",intervals,rawPayload:{reviewContext:{trainingGoal:"z2"}}});
  assert.equal(isEligibleZ2Run(high),false);
  assert.notEqual(getWorkoutAnalysisRoute(high).analysisRoute,ANALYSIS_ROUTES.Z2_RUN);
  const confirmed=workout({...high,rawPayload:{reviewContext:{trainingGoal:"z2",z2HrConfirmed:true}}});
  assert.equal(isEligibleZ2Run(confirmed),true);
}
console.log("analysisRouting tests passed");

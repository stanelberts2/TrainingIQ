import { PERFORMANCE_QUALIFICATIONS, isEligibleForCriticalSpeed } from "./performanceQualification.js";
import { getWorkoutAnalysisRoute } from "./analysisRouting.js";
import { createPerformanceEvidence, SOURCE_FAMILIES } from "./performanceEvidence.js";

export { isEligibleForCriticalSpeed } from "./performanceQualification.js";

export function createExplicitPerformanceObservation(input = {}) {
  const reasons = [];
  const measurement = (key, label) => {
    const value = input[key];
    if (value == null || value === "") { reasons.push(`missing_${label}`); return null; }
    if (!Number.isFinite(value) || value <= 0) { reasons.push(`invalid_${label}`); return null; }
    return value;
  };
  const distanceMeters = measurement("distanceMeters", "distance");
  const durationSeconds = measurement("durationSeconds", "duration");
  const qualification = input.qualification ?? null;
  if (!PERFORMANCE_QUALIFICATIONS.includes(qualification)) reasons.push("unknown_qualification");
  // Date is optional for explicit observations, but supplied dates must be real ISO calendar dates.
  const date = input.date ?? null;
  if (date !== null && !validDate(date)) reasons.push("invalid_date");
  const sourceFamily = input.sourceFamily ?? "manual";
  if (!SOURCE_FAMILIES.includes(sourceFamily)) reasons.push("unknown_source_family");
  let speedMetersPerSecond = distanceMeters !== null && durationSeconds !== null ? distanceMeters / durationSeconds : null;
  let paceSecondsPerKm = distanceMeters !== null && durationSeconds !== null ? durationSeconds / (distanceMeters / 1000) : null;
  if (speedMetersPerSecond !== null && (!Number.isFinite(speedMetersPerSecond) || speedMetersPerSecond <= 0 || !Number.isFinite(paceSecondsPerKm) || paceSecondsPerKm <= 0)) {
    reasons.push("invalid_speed_pace"); speedMetersPerSecond = null; paceSecondsPerKm = null;
  }
  const status = reasons.length ? "invalid" : "available";
  const result = {
    performanceId: input.performanceId ?? input.id ?? JSON.stringify([input.workoutId ?? null, date, qualification, distanceMeters, durationSeconds, input.source ?? "manual"]),
    workoutId: input.workoutId ?? null, date, distanceMeters, durationSeconds, paceSecondsPerKm, speedMetersPerSecond,
    qualification, source: input.source ?? "manual", sourceFamily,
    maximality: qualification === "credible_best_effort" ? "credible" : PERFORMANCE_QUALIFICATIONS.includes(qualification) ? "confirmed" : "unknown",
    dataQuality: { status: status === "invalid" ? "poor" : "unknown", reasons: [...reasons] },
    context: structuredClone(input.context ?? {}), status, reasons,
  };
  result.eligibleFor = { criticalSpeed: isEligibleForCriticalSpeed(result), racePerformance: status === "available" && qualification === "race" };
  return result;
}

export function getWorkoutPerformanceObservations(workout = {}) {
  const route = getWorkoutAnalysisRoute(workout);
  if (route.analysisRoute !== "race_run" || route.family !== "race" || route.subtype !== "run") return [];
  const activity = workout.rawPayload?.strava_activity;
  const explicitlyRace = workout.workoutType === "race" || workout.rawPayload?.reviewContext?.trainingGoal === "race" || activity?.workout_type === 1;
  if (!explicitlyRace) return [];
  // Strava elapsed time is a full activity clock; rounded durationMin/moving time is not a race result.
  const durationSeconds = activity ? activity.elapsed_time : workout.durationSeconds;
  const distanceMeters = activity ? activity.distance : Number.isFinite(workout.distanceKm) ? workout.distanceKm * 1000 : null;
  const observation = createExplicitPerformanceObservation({ workoutId: workout.id, date: workout.date,
    distanceMeters, durationSeconds, qualification: "race", source: workout.source ?? "manual", sourceFamily: "race",
    context: { analysisRoute: route.analysisRoute, distanceField: activity ? "rawPayload.strava_activity.distance" : "distanceKm",
      durationField: activity ? "rawPayload.strava_activity.elapsed_time" : "durationSeconds", scope: "full_activity" },
  });
  return observation.status === "available" ? [observation] : [];
}

export function toCriticalSpeedInputs(performances = []) {
  return performances.filter(isEligibleForCriticalSpeed).map((p) => ({ id: p.performanceId ?? p.id,
    workoutId: p.workoutId ?? null, date: p.date ?? null, distanceMeters: p.distanceMeters, durationSeconds: p.durationSeconds,
    qualification: p.qualification, source: p.source ?? null }));
}

export function getPerformanceObservationEvidence(observation) {
  if (observation?.qualification !== "race") return [];
  const available = isEligibleForCriticalSpeed(observation) && observation.status === "available";
  return [createPerformanceEvidence({ metricId: "race_time", value: available ? observation.durationSeconds : null,
    status: available ? "available" : "unavailable", workoutId: observation.workoutId, date: observation.date,
    evidenceId: JSON.stringify(["race_time", observation.performanceId, 1]),
    source: observation.source, sourceFamily: "race", dataQuality: observation.dataQuality,
    context: { performanceId: observation.performanceId, distanceMeters: observation.distanceMeters,
      paceSecondsPerKm: observation.paceSecondsPerKm, provenance: observation.context },
  })];
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

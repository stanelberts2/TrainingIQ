import { getPreferredAnalysisLaps } from "./analysisLaps.js";
import { getWorkoutAnalysisRoute } from "./analysisRouting.js";
import { getOverUnderAnalysisLapRoles } from "./overUnderDetection.js";

const SUPPORTED_STRUCTURES = new Set(["distance_repeats", "time_repeats", "over_under"]);

export function getAnalysisLapRoles(workout = {}, route = null) {
  const effectiveRoute = route || getWorkoutAnalysisRoute(workout);
  const selection = getPreferredAnalysisLaps(workout);
  const sourceLaps = (selection.laps || []).map((lap, index) => ({
    ...lap,
    analysisIndex: index,
  }));

  if (!sourceLaps.length || !SUPPORTED_STRUCTURES.has(effectiveRoute.structure)) {
    return roleResult({
      selection,
      route: effectiveRoute,
      laps: sourceLaps.map((lap) => withRole(lap, "unknown", "no_interval_structure")),
    });
  }

  if (effectiveRoute.structure === "over_under") {
    return roleResult({
      selection,
      route: effectiveRoute,
      laps: getOverUnderAnalysisLapRoles(sourceLaps, workout),
    });
  }

  const candidateIndexes = sourceLaps
    .map((lap, index) => ({ lap, index }))
    .filter(({ lap }) => isWorkCandidateForRoute(lap, effectiveRoute))
    .map(({ index }) => index);
  const workIndexes = selectPatternWorkIndexes(sourceLaps, candidateIndexes, effectiveRoute);
  const assigned = assignSequentialRoles(sourceLaps, workIndexes, effectiveRoute);

  return roleResult({
    selection,
    route: effectiveRoute,
    laps: assigned,
  });
}

function selectPatternWorkIndexes(laps, candidateIndexes, route) {
  const ordered = [...new Set(candidateIndexes)].sort((a, b) => a - b);
  const trimmed = trimBoundaryCooldownCandidates(laps, ordered, route);
  const expectedReps = expectedRepsForRoute(route);
  const reps = Math.max(0, Math.min(
    trimmed.length || ordered.length,
    expectedReps || Math.round(numberOrZero(route.reps)),
  ));
  const patternCandidates = trimmed.length ? trimmed : ordered;
  if (!patternCandidates.length || !reps) return patternCandidates;
  if (patternCandidates.length <= reps) return patternCandidates;

  const windows = [];
  for (let start = 0; start <= patternCandidates.length - reps; start += 1) {
    const indexes = patternCandidates.slice(start, start + reps);
    windows.push({
      indexes,
      score: scoreWorkWindow(laps, indexes, route),
      start,
    });
  }

  windows.sort((a, b) => b.score - a.score || a.start - b.start);
  return windows[0]?.indexes || patternCandidates.slice(0, reps);
}

function trimBoundaryCooldownCandidates(laps, ordered, route) {
  if (route.structure !== "distance_repeats" || ordered.length < 4) return ordered;
  const durations = ordered
    .map((index) => numberOrZero(laps[index]?.durationSeconds))
    .filter(Boolean)
    .sort((a, b) => a - b);
  const medianDuration = median(durations);
  if (!medianDuration) return ordered;

  let trimmed = [...ordered];
  while (trimmed.length >= 4 && isSlowBoundaryCandidate(laps[trimmed[0]], medianDuration)) {
    trimmed = trimmed.slice(1);
  }
  while (trimmed.length >= 4 && isSlowBoundaryCandidate(laps[trimmed[trimmed.length - 1]], medianDuration)) {
    trimmed = trimmed.slice(0, -1);
  }
  return trimmed;
}

function isSlowBoundaryCandidate(lap, medianDuration) {
  const duration = numberOrZero(lap?.durationSeconds);
  return duration >= medianDuration * 1.25 && duration - medianDuration >= 45;
}

function expectedRepsForRoute(route) {
  const titleReps = String(route.title || "").match(/\b(\d{1,2})\s*[x×]\s*\d+/i);
  return numberOrZero(titleReps?.[1]) || Math.round(numberOrZero(route.reps));
}

function scoreWorkWindow(laps, indexes, route) {
  let recoveryLinks = 0;
  let rhythmScore = 0;

  for (let index = 0; index < indexes.length - 1; index += 1) {
    const current = indexes[index];
    const next = indexes[index + 1];
    const between = laps.slice(current + 1, next);
    if (between.some((lap) => isLikelyRecoveryLap(lap, route)) || between.length) {
      recoveryLinks += 1;
    }
    rhythmScore -= Math.abs((next - current) - 2) * 0.1;
  }

  return (recoveryLinks * 10) + rhythmScore;
}

function assignSequentialRoles(laps, workIndexes, route) {
  const workSet = new Set(workIndexes);
  const firstWork = workIndexes[0];
  const lastWork = workIndexes[workIndexes.length - 1];

  if (!workIndexes.length) {
    return laps.map((lap) => withRole(lap, "unknown", "no_work_pattern"));
  }

  return laps.map((lap, index) => {
    if (workSet.has(index)) return withRole(lap, "work", "matches_repeat_pattern");
    if (index < firstWork) return withRole(lap, "warmup", "before_first_work");
    if (index > lastWork) {
      if (index === lastWork + 1 && index < laps.length - 1 && isLikelyRecoveryLap(lap, route)) {
        return withRole(lap, "recovery", "recovery_before_cooldown");
      }
      return withRole(lap, "cooldown", "after_last_work");
    }
    return withRole(lap, "recovery", "between_work_repeats");
  });
}

function isWorkCandidateForRoute(lap, route) {
  if (route.structure === "distance_repeats") {
    const target = numberOrZero(route.workDistance);
    const distance = numberOrZero(lap.distanceMeters);
    if (!target || !distance) return false;
    return Math.abs(distance - target) <= distanceTolerance(target);
  }

  if (route.structure === "time_repeats") {
    const target = numberOrZero(route.workDuration);
    const duration = numberOrZero(lap.durationSeconds);
    if (!target || !duration) return false;
    return Math.abs(duration - target) <= durationTolerance(target);
  }

  return false;
}

function isLikelyRecoveryLap(lap, route) {
  const duration = numberOrZero(lap.durationSeconds);
  const distance = numberOrZero(lap.distanceMeters);
  const workDistance = numberOrZero(route.workDistance);
  const workDuration = numberOrZero(route.workDuration);

  if (route.structure === "distance_repeats" && workDistance) {
    return duration >= 15 && duration <= 600 && (!distance || distance <= workDistance * 0.8);
  }

  if (route.structure === "time_repeats" && workDuration) {
    return duration >= 15 && duration <= Math.max(300, workDuration * 0.75);
  }

  return duration >= 15 && duration <= 600;
}

function distanceTolerance(target) {
  return Math.max(30, target * 0.08);
}

function durationTolerance(target) {
  return Math.max(20, target * 0.12);
}

function median(values) {
  if (!values.length) return 0;
  const middle = Math.floor(values.length / 2);
  return values.length % 2
    ? values[middle]
    : (values[middle - 1] + values[middle]) / 2;
}

function roleResult({ selection, route, laps }) {
  const counts = laps.reduce((result, lap) => {
    result[lap.analysisRole] = (result[lap.analysisRole] || 0) + 1;
    return result;
  }, { warmup: 0, work: 0, recovery: 0, cooldown: 0, unknown: 0 });

  return {
    source: selection.source,
    metadata: selection.metadata || {},
    route,
    laps,
    counts,
    workLaps: laps.filter((lap) => lap.analysisRole === "work"),
    recoveryLaps: laps.filter((lap) => lap.analysisRole === "recovery"),
    warmupLaps: laps.filter((lap) => lap.analysisRole === "warmup"),
    cooldownLaps: laps.filter((lap) => lap.analysisRole === "cooldown"),
  };
}

function withRole(lap, analysisRole, analysisRoleReason) {
  return {
    ...lap,
    analysisRole,
    analysisRoleReason,
  };
}

function numberOrZero(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

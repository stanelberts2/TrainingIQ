import { getAnalysisBlocks } from "./analysisBlocks.js";
import { ANALYSIS_ROUTES, getWorkoutAnalysisRoute } from "./analysisRouting.js";

const SUPPORTED_ROUTES = new Set([
  ANALYSIS_ROUTES.VO2_DISTANCE_REPEATS,
  ANALYSIS_ROUTES.THRESHOLD_DISTANCE_REPEATS,
  ANALYSIS_ROUTES.THRESHOLD_TIME_REPEATS,
]);

export function getWorkoutComparability(workoutA = {}, workoutB = {}) {
  const profileA = comparableProfile(workoutA);
  const profileB = comparableProfile(workoutB);
  const reasons = [];

  if (!profileA.supported || !profileB.supported) {
    return result(false, "none", null, [
      profileA.supported ? null : `unsupported_a:${profileA.analysisRoute}`,
      profileB.supported ? null : `unsupported_b:${profileB.analysisRoute}`,
    ]);
  }

  if (profileA.subtype !== "run" || profileB.subtype !== "run") {
    return result(false, "none", null, [`different_subtype:${profileA.subtype || "none"}_vs_${profileB.subtype || "none"}`]);
  }
  reasons.push("same_subtype:run");

  if (profileA.family !== profileB.family) {
    return result(false, "none", null, [...reasons, `different_family:${profileA.family || "none"}_vs_${profileB.family || "none"}`]);
  }
  reasons.push(`same_family:${profileA.family}`);

  if (profileA.structure !== profileB.structure) {
    return result(false, "none", null, [...reasons, `different_structure:${structureLabel(profileA)}_vs_${structureLabel(profileB)}`]);
  }
  reasons.push(`same_structure:${profileA.structure}`);

  if (profileA.structure === "distance_repeats") {
    return compareDistanceRepeats(profileA, profileB, reasons);
  }

  if (profileA.structure === "time_repeats") {
    return compareTimeRepeats(profileA, profileB, reasons);
  }

  return result(false, "none", null, [...reasons, `unsupported_structure:${profileA.structure || "none"}`]);
}

function comparableProfile(workout) {
  const route = getWorkoutAnalysisRoute(workout);
  const blocks = route.family === "threshold" && route.subtype === "run"
    ? getAnalysisBlocks(workout, route)
    : null;
  const reps = Math.round(numberOrZero(blocks?.workBlocks?.length || route.reps));
  const profile = {
    route,
    family: route.family || null,
    subtype: route.subtype || null,
    structure: route.structure || null,
    workDistance: numberOrZero(route.workDistance),
    workDuration: numberOrZero(route.workDuration),
    reps,
    analysisRoute: route.analysisRoute,
  };

  return {
    ...profile,
    supported: SUPPORTED_ROUTES.has(route.analysisRoute),
    key: comparabilityKey(profile),
  };
}

function compareDistanceRepeats(profileA, profileB, reasons) {
  if (!profileA.workDistance || !profileB.workDistance || profileA.workDistance !== profileB.workDistance) {
    return result(false, "none", null, [
      ...reasons,
      `different_work_distance:${profileA.workDistance || "none"}_vs_${profileB.workDistance || "none"}`,
    ]);
  }
  reasons.push(`same_work_distance:${profileA.workDistance}`);

  const repDifference = Math.abs(profileA.reps - profileB.reps);
  reasons.push(`rep_difference:${repDifference}`);

  if (repDifference === 0) {
    return result(true, "exact", profileA.key, [...reasons, "comparison_level:exact"]);
  }

  const maxReps = Math.max(profileA.reps, profileB.reps);
  const repDifferencePct = maxReps ? repDifference / maxReps : 1;
  reasons.push(`rep_difference_pct:${Math.round(repDifferencePct * 100)}`);

  if (repDifferencePct <= 0.25) {
    return result(true, "similar", profileA.key, [...reasons, "comparison_level:similar"]);
  }

  return result(false, "none", null, [...reasons, "comparison_level:none"]);
}

function compareTimeRepeats(profileA, profileB, reasons) {
  if (!profileA.workDuration || !profileB.workDuration || profileA.workDuration !== profileB.workDuration) {
    return result(false, "none", null, [
      ...reasons,
      `different_work_duration:${profileA.workDuration || "none"}_vs_${profileB.workDuration || "none"}`,
    ]);
  }
  reasons.push(`same_work_duration:${profileA.workDuration}`);

  const repDifference = Math.abs(profileA.reps - profileB.reps);
  reasons.push(`rep_difference:${repDifference}`);

  if (repDifference === 0) {
    return result(true, "exact", profileA.key, [...reasons, "comparison_level:exact"]);
  }

  if (repDifference <= 1) {
    return result(true, "similar", profileA.key, [...reasons, "comparison_level:similar"]);
  }

  return result(false, "none", null, [...reasons, "comparison_level:none"]);
}

function comparabilityKey(profile) {
  if (profile.subtype !== "run" || !profile.family || !profile.structure) return null;
  if (profile.structure === "distance_repeats" && profile.workDistance) {
    return `${profile.family}_run_distance_${profile.workDistance}`;
  }
  if (profile.structure === "time_repeats" && profile.workDuration) {
    return `${profile.family}_run_time_${profile.workDuration}`;
  }
  return null;
}

function structureLabel(profile) {
  if (profile.structure === "distance_repeats") return "distance";
  if (profile.structure === "time_repeats") return "time";
  return profile.structure || "none";
}

function result(comparable, level, key, reasons = []) {
  return {
    comparable,
    level,
    reasons: reasons.filter(Boolean),
    key,
  };
}

function numberOrZero(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

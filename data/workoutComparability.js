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
  const blocks = SUPPORTED_ROUTES.has(route.analysisRoute) && route.subtype === "run"
    ? getAnalysisBlocks(workout, route)
    : null;
  const reps = Math.round(numberOrZero((route.family === "threshold" ? blocks?.workBlocks?.length : null) || route.reps));
  const profile = {
    route,
    family: route.family || null,
    subtype: route.subtype || null,
    structure: route.structure || null,
    workDistance: numberOrZero(route.workDistance),
    workDuration: numberOrZero(route.workDuration),
    reps,
    recoveryGaps: explicitRecoveryGaps(blocks),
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
    return compareRecovery(profileA, profileB, reasons);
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
    return compareRecovery(profileA, profileB, reasons);
  }

  if (repDifference <= 1) {
    return result(true, "similar", profileA.key, [...reasons, "comparison_level:similar"]);
  }

  return result(false, "none", null, [...reasons, "comparison_level:none"]);
}


// Only use explicitly labeled rest/recovery laps strictly between work blocks.
// Missing evidence does not become zero seconds. Structural matches with unknown
// recovery remain useful, but are explicitly marked as such.
function explicitRecoveryGaps(selection) {
 const blocks=selection?.workBlocks||[],laps=selection?.laps||[];
 if(blocks.length<2||!laps.length)return null;
 const index=new Map();
 for(let i=0;i<laps.length;i++){
  const id=laps[i].intervalIndex;
  if(id==null||index.has(String(id)))return null;
  index.set(String(id),i);
 }
 const bounds=blocks.map(b=>{
  const positions=(b.sourceLapIndexes||[]).map(id=>index.get(String(id)));
  return positions.length&&positions.every(Number.isInteger)?[Math.min(...positions),Math.max(...positions)]:null;
 });
 if(bounds.some(b=>!b))return null;
 const gaps=[];
 for(let i=1;i<bounds.length;i++){
  const end=bounds[i-1][1],start=bounds[i][0];
  if(start<=end+1)return null;
  const between=laps.slice(end+1,start);
  if(!between.every(l=>["recovery","rest"].includes(String(l.lapRole||"").toLowerCase())&&numberOrZero(l.durationSeconds)>0))return null;
  gaps.push(between.reduce((n,l)=>n+numberOrZero(l.durationSeconds),0));
 }
 return gaps;
}
function compareRecovery(a,b,reasons){
 const x=a.recoveryGaps,y=b.recoveryGaps;
 if(!x||!y||x.length!==y.length)return result(true,"exact",a.key,[...reasons,"recovery_unverified","comparison_level:exact"]);
 // Five seconds is a recording tolerance, not a physiological equivalence threshold.
 const differs=x.some((seconds,i)=>Math.abs(seconds-y[i])>5);
 return result(true,differs?"similar":"exact",a.key,[...reasons,differs?"different_explicit_recovery":"same_explicit_recovery",differs?"comparison_level:similar":"comparison_level:exact"]);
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

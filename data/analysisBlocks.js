import { getAnalysisLapRoles } from "./analysisLapRoles.js";
import { getWorkoutAnalysisRoute } from "./analysisRouting.js";
import { detectThresholdEffortBlocksFromLaps, effectiveThresholdAnalysisLapsFromBlocks } from "./thresholdEffortBlocks.js";

export function getAnalysisBlocks(workout = {}, route = null) {
  const effectiveRoute = route || getWorkoutAnalysisRoute(workout);
  const roleSelection = getAnalysisLapRoles(workout, effectiveRoute);

  if (effectiveRoute.structure === "over_under") {
    return {
      route: effectiveRoute,
      source: roleSelection.source,
      laps: roleSelection.laps,
      workBlocks: [],
      recoveryBlocks: roleSelection.recoveryLaps.map((lap, index) => blockFromLaps("recovery", index + 1, [lap])),
      warmupLaps: roleSelection.warmupLaps,
      cooldownLaps: roleSelection.cooldownLaps,
    };
  }

  if (effectiveRoute.family === "threshold" && effectiveRoute.subtype === "run"
    && effectiveRoute.structure !== "distance_repeats") {
    const thresholdBlocks = detectThresholdEffortBlocksFromLaps(roleSelection.laps);
    return {
      route: effectiveRoute,
      source: roleSelection.source,
      laps: effectiveThresholdAnalysisLapsFromBlocks(roleSelection.laps, thresholdBlocks),
      workBlocks: thresholdBlocks.workBlocks,
      recoveryBlocks: thresholdBlocks.recoveryBlocks,
      warmupLaps: thresholdBlocks.warmupLaps,
      cooldownLaps: thresholdBlocks.cooldownLaps,
    };
  }

  if (effectiveRoute.structure === "time_repeats") {
    return {
      route: effectiveRoute,
      source: roleSelection.source,
      laps: roleSelection.laps,
      ...reconstructTimeRepeatBlocks(roleSelection.laps, effectiveRoute),
    };
  }

  return {
    route: effectiveRoute,
    source: roleSelection.source,
    laps: roleSelection.laps,
    workBlocks: roleSelection.workLaps.map((lap, index) => blockFromLaps("work", index + 1, [lap])),
    recoveryBlocks: roleSelection.recoveryLaps.map((lap, index) => blockFromLaps("recovery", index + 1, [lap])),
  };
}

export function getEffectiveAnalysisLaps(workout = {}, route = null) {
  const blockSelection = getAnalysisBlocks(workout, route);
  if (blockSelection.route?.structure !== "time_repeats") return blockSelection.laps;

  const roleByLapIndex = new Map();
  blockSelection.workBlocks.forEach((block) => {
    block.sourceLapIndexes.forEach((index) => roleByLapIndex.set(String(index), "work"));
  });
  blockSelection.recoveryBlocks.forEach((block) => {
    block.sourceLapIndexes.forEach((index) => roleByLapIndex.set(String(index), "recovery"));
  });

  const workPositions = blockSelection.laps
    .map((lap, index) => roleByLapIndex.get(String(lap.intervalIndex)) === "work" ? index : -1)
    .filter((index) => index >= 0);
  const firstWork = workPositions[0];
  const lastWork = workPositions[workPositions.length - 1];

  return blockSelection.laps.map((lap, index) => {
    const blockRole = roleByLapIndex.get(String(lap.intervalIndex));
    if (blockRole) return { ...lap, effectiveAnalysisRole: blockRole };
    if (workPositions.length && index < firstWork) return { ...lap, effectiveAnalysisRole: "warmup" };
    if (workPositions.length && index > lastWork) return { ...lap, effectiveAnalysisRole: "cooldown" };
    return { ...lap, effectiveAnalysisRole: lap.analysisRole || "unknown" };
  });
}

function reconstructTimeRepeatBlocks(laps = [], route = {}) {
  const target = numberOrZero(route.workDuration);
  const expectedReps = Math.round(numberOrZero(route.reps));
  if (!target || !expectedReps) {
    return { workBlocks: [], recoveryBlocks: [] };
  }

  const tolerance = Math.max(20, target * 0.035);
  const workBlocks = [];
  const recoveryBlocks = [];
  let index = 0;

  while (index < laps.length && workBlocks.length < expectedReps) {
    if (isClearRecoveryLap(laps[index])) {
      const recovery = collectRecoveryBlock(laps, index, recoveryBlocks.length + 1);
      recoveryBlocks.push(recovery.block);
      index = recovery.nextIndex;
      continue;
    }

    if (!isTimeWorkBlockStart(laps, index, target, tolerance)) {
      index += 1;
      continue;
    }

    const reconstruction = collectTimeWorkBlock(laps, index, target, tolerance);
    if (!reconstruction.block) {
      index += 1;
      continue;
    }

    workBlocks.push({
      ...reconstruction.block,
      blockIndex: workBlocks.length + 1,
    });
    index = reconstruction.nextIndex;

    if (index < laps.length && isClearRecoveryLap(laps[index], reconstruction.block.avgPaceSecPerKm)) {
      const recovery = collectRecoveryBlock(laps, index, recoveryBlocks.length + 1, reconstruction.block.avgPaceSecPerKm);
      recoveryBlocks.push(recovery.block);
      index = recovery.nextIndex;
    }
  }

  return { workBlocks, recoveryBlocks };
}

function isTimeWorkBlockStart(laps = [], index = 0, target = 0, tolerance = 0) {
  const lap = laps[index];
  if (!lap || isClearRecoveryLap(lap)) return false;
  const duration = numberOrZero(lap.durationSeconds);
  const distance = numberOrZero(lap.distanceMeters);
  if (!duration || !distance) return false;
  if (Math.abs(target - duration) <= tolerance) return true;
  if (!isMeaningfulWorkSegment(lap)) return false;

  const next = laps[index + 1];
  if (!next || isClearRecoveryLap(next, paceFromTotals(duration, distance))) return false;
  if (!isMeaningfulWorkSegment(next)) return false;
  if (!isComparableWorkPace(next, paceFromTotals(duration, distance))) return false;

  const previous = laps[index - 1];
  const previousPace = previous ? paceFromTotals(previous.durationSeconds, previous.distanceMeters) : 0;
  if (!previous || isClearRecoveryLap(previous)) return true;
  if (!isMeaningfulWorkSegment(previous)) return true;
  if (!previousPace) return true;
  return paceFromTotals(duration, distance) <= previousPace * 0.9;
}

function isMeaningfulWorkSegment(lap = {}) {
  return numberOrZero(lap.durationSeconds) >= 30 && numberOrZero(lap.distanceMeters) >= 100;
}

function collectTimeWorkBlock(laps, startIndex, target, tolerance) {
  const segments = [];
  let index = startIndex;
  let duration = 0;

  while (index < laps.length) {
    const lap = laps[index];
    const lapDuration = numberOrZero(lap.durationSeconds);
    if (!lapDuration) {
      index += 1;
      continue;
    }

    const currentPace = paceForLaps(segments);
    if (segments.length && duration >= target - tolerance && isClearRecoveryLap(lap, currentPace)) {
      break;
    }

    const previousGap = Math.abs(target - duration);
    const nextDuration = duration + lapDuration;
    const nextGap = Math.abs(target - nextDuration);
    const improvesTarget = nextGap < previousGap;
    const wouldCompleteBlock = nextGap <= tolerance;
    const similarPartial = segments.length
      && improvesTarget
      && isComparableWorkPace(lap, currentPace);
    const safeContinuation = segments.length
      && improvesTarget
      && !isClearRecoveryLap(lap, currentPace)
      && duration < target - tolerance;

    if (!segments.length || similarPartial || (safeContinuation && !wouldCompleteBlock)) {
      segments.push(lap);
      duration = nextDuration;
      index += 1;
      if (Math.abs(target - duration) <= tolerance && isNextRecoveryBoundary(laps, index, paceForLaps(segments))) {
        break;
      }
      continue;
    }

    break;
  }

  if (!segments.length || Math.abs(target - duration) > tolerance) {
    return { block: null, nextIndex: startIndex + 1 };
  }

  return {
    block: blockFromLaps("work", 0, segments),
    nextIndex: index,
  };
}

function collectRecoveryBlock(laps, startIndex, blockIndex, referencePace = 0) {
  const segments = [];
  let index = startIndex;

  while (index < laps.length && isClearRecoveryLap(laps[index], referencePace)) {
    segments.push(laps[index]);
    index += 1;
  }

  return {
    block: blockFromLaps("recovery", blockIndex, segments),
    nextIndex: index,
  };
}

function blockFromLaps(type, blockIndex, sourceLaps = []) {
  const durationSeconds = sourceLaps.reduce((sum, lap) => sum + numberOrZero(lap.durationSeconds), 0);
  const distanceMeters = sourceLaps.reduce((sum, lap) => sum + numberOrZero(lap.distanceMeters), 0);
  const hrWeighted = sourceLaps.reduce((sum, lap) => {
    const hr = validHr(lap.avgHr);
    const duration = numberOrZero(lap.durationSeconds);
    return sum + (hr && duration ? hr * duration : 0);
  }, 0);
  const hrWeight = sourceLaps.reduce((sum, lap) => {
    const hr = validHr(lap.avgHr);
    const duration = numberOrZero(lap.durationSeconds);
    return sum + (hr && duration ? duration : 0);
  }, 0);
  const maxHr = Math.max(0, ...sourceLaps.map((lap) => validHr(lap.maxHr)));

  return {
    type,
    blockIndex,
    durationSeconds,
    distanceMeters,
    avgPaceSecPerKm: paceFromTotals(durationSeconds, distanceMeters),
    avgHr: hrWeight ? hrWeighted / hrWeight : null,
    maxHr: maxHr || null,
    sourceLapIndexes: sourceLaps.map((lap) => lap.intervalIndex),
    sourceLaps,
  };
}

function isNextRecoveryBoundary(laps, nextIndex, referencePace) {
  if (nextIndex >= laps.length) return true;
  return isClearRecoveryLap(laps[nextIndex], referencePace);
}

function isClearRecoveryLap(lap = {}, referencePace = 0) {
  const duration = numberOrZero(lap.durationSeconds);
  const distance = numberOrZero(lap.distanceMeters);
  const pace = paceFromTotals(duration, distance);
  if (!duration) return false;
  if (duration > 420) return false;
  if (distance <= 80 && duration >= 20) return true;
  if (referencePace && pace && pace >= referencePace * 1.45) return true;
  return distance <= 350 && duration >= 45 && duration <= 300 && (!pace || pace >= 420);
}

function isComparableWorkPace(lap = {}, referencePace = 0) {
  const pace = paceFromTotals(lap.durationSeconds, lap.distanceMeters);
  if (!referencePace || !pace) return false;
  return Math.abs(pace - referencePace) <= Math.max(20, referencePace * 0.1);
}

function paceForLaps(laps = []) {
  const duration = laps.reduce((sum, lap) => sum + numberOrZero(lap.durationSeconds), 0);
  const distance = laps.reduce((sum, lap) => sum + numberOrZero(lap.distanceMeters), 0);
  return paceFromTotals(duration, distance);
}

function paceFromTotals(durationSeconds, distanceMeters) {
  const duration = numberOrZero(durationSeconds);
  const distance = numberOrZero(distanceMeters);
  if (!duration || !distance) return 0;
  return duration / (distance / 1000);
}

function validHr(value) {
  const hr = numberOrZero(value);
  return hr >= 35 && hr <= 230 ? hr : 0;
}

function numberOrZero(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

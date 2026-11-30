import { getPreferredAnalysisLaps } from "./analysisLaps.js";

export const THRESHOLD_PACE_RANGE = {
  minSecPerKm: 250,
  maxSecPerKm: 280,
  continuityPct: 0.1,
};

const DURATION_BUCKETS = [300, 360, 420, 480, 540, 600, 720, 900, 1200];
const DISTANCE_BUCKETS = [400, 600, 800, 1000, 1200, 1600, 2000, 2400, 3000];

export function detectThresholdEffortBlocks(workout = {}) {
  const selection = getPreferredAnalysisLaps(workout);
  return {
    source: selection.source,
    metadata: selection.metadata || {},
    ...detectThresholdEffortBlocksFromLaps(selection.laps || []),
  };
}

export function detectThresholdEffortBlocksFromLaps(laps = []) {
  const sourceLaps = laps.map((lap, index) => ({
    ...lap,
    analysisIndex: index,
    intervalIndex: lap.intervalIndex || index + 1,
  }));
  const workBlocks = [];
  const recoveryBlocks = [];
  let segments = [];
  let recoverySegments = [];

  sourceLaps.forEach((lap, index) => {
    if (segments.length) {
      const currentPace = paceForLaps(segments);
      const currentHr = avgHrForLaps(segments);
      if (isThresholdRecoveryBoundary(lap, currentPace, currentHr)) {
        workBlocks.push(blockFromLaps("work", workBlocks.length + 1, segments));
        segments = [];

        if (hasFutureThresholdWorkStart(sourceLaps, index + 1)) {
          recoverySegments = [lap];
        }
        return;
      }

      if (isThresholdWorkContinuation(lap, segments)) {
        segments.push(lap);
        return;
      }

      workBlocks.push(blockFromLaps("work", workBlocks.length + 1, segments));
      segments = [];
    }

    if (recoverySegments.length) {
      if (isThresholdRecoveryBoundary(lap, paceForLaps(workBlocks.at(-1)?.sourceLaps || []), workBlocks.at(-1)?.avgHr || 0)) {
        recoverySegments.push(lap);
        return;
      }
      recoveryBlocks.push(blockFromLaps("recovery", recoveryBlocks.length + 1, recoverySegments));
      recoverySegments = [];
    }

    if (isThresholdWorkStart(sourceLaps, index)) {
      segments = [lap];
    }
  });

  if (segments.length) workBlocks.push(blockFromLaps("work", workBlocks.length + 1, segments));
  if (recoverySegments.length) recoveryBlocks.push(blockFromLaps("recovery", recoveryBlocks.length + 1, recoverySegments));

  return {
    laps: sourceLaps,
    workBlocks,
    recoveryBlocks,
    warmupLaps: boundaryLaps(sourceLaps, workBlocks, recoveryBlocks, "warmup"),
    cooldownLaps: boundaryLaps(sourceLaps, workBlocks, recoveryBlocks, "cooldown"),
  };
}

export function thresholdStructureFromEffortBlocks(blockSelection = {}) {
  const workBlocks = blockSelection.workBlocks || [];
  if (workBlocks.length < 2) return null;

  const durations = workBlocks.map((block) => numberOrZero(block.durationSeconds)).filter(Boolean);
  const distances = workBlocks.map((block) => numberOrZero(block.distanceMeters)).filter(Boolean);
  const representativeDuration = roundToLogicalDuration(median(durations));
  const representativeDistance = roundToLogicalDistance(median(distances));
  const durationStable = isStableAround(durations, representativeDuration, Math.max(25, representativeDuration * 0.08));
  const distanceStable = isStableAround(distances, representativeDistance, Math.max(30, representativeDistance * 0.08));
  const hasMultiLapWorkBlocks = workBlocks.some((block) => block.sourceLapIndexes.length > 1);
  const recovery = median((blockSelection.recoveryBlocks || []).map((block) => numberOrZero(block.durationSeconds)).filter(Boolean)) || null;

  if ((hasMultiLapWorkBlocks || representativeDuration >= 480) && durationStable) {
    return buildStructure("time_repeats", workBlocks, recovery, {
      workDuration: representativeDuration,
      reason: `threshold_effort_bouts:${durations.map((duration) => Math.round(duration)).join("/")}`,
    });
  }

  if (distanceStable) {
    return buildStructure("distance_repeats", workBlocks, recovery, {
      workDistance: representativeDistance,
      reason: `threshold_effort_distances:${distances.map((distance) => Math.round(distance)).join("/")}`,
    });
  }

  if (durationStable) {
    return buildStructure("time_repeats", workBlocks, recovery, {
      workDuration: representativeDuration,
      reason: `threshold_effort_bouts:${durations.map((duration) => Math.round(duration)).join("/")}`,
    });
  }

  return null;
}

export function effectiveThresholdAnalysisLapsFromBlocks(laps = [], blockSelection = {}) {
  const roleByIndex = new Map();
  (blockSelection.workBlocks || []).forEach((block) => {
    block.sourceLapIndexes.forEach((index) => roleByIndex.set(String(index), "work"));
  });
  (blockSelection.recoveryBlocks || []).forEach((block) => {
    block.sourceLapIndexes.forEach((index) => roleByIndex.set(String(index), "recovery"));
  });

  const workPositions = laps
    .map((lap, index) => roleByIndex.get(String(lap.intervalIndex)) === "work" ? index : -1)
    .filter((index) => index >= 0);
  const firstWork = workPositions[0];
  const lastWork = workPositions[workPositions.length - 1];

  return laps.map((lap, index) => {
    const blockRole = roleByIndex.get(String(lap.intervalIndex));
    if (blockRole) return { ...lap, analysisRole: blockRole, effectiveAnalysisRole: blockRole };
    if (workPositions.length && index < firstWork) return { ...lap, analysisRole: "warmup", effectiveAnalysisRole: "warmup" };
    if (workPositions.length && index > lastWork) return { ...lap, analysisRole: "cooldown", effectiveAnalysisRole: "cooldown" };
    return { ...lap, effectiveAnalysisRole: lap.analysisRole || "unknown" };
  });
}

function isThresholdWorkStart(laps, index) {
  const lap = laps[index];
  if (!isMeaningfulMovingLap(lap)) return false;
  const pace = secondsPerKmForLap(lap);
  if (!isThresholdPace(pace)) return false;

  const next = laps[index + 1];
  if (!next) return true;
  if (isThresholdRecoveryBoundary(next, pace, validHr(lap.avgHr))) return true;
  return isMeaningfulMovingLap(next) && (isThresholdPace(secondsPerKmForLap(next)) || isComparablePace(next, pace));
}

function isThresholdWorkContinuation(lap, currentSegments) {
  if (!isMeaningfulMovingLap(lap)) return false;
  const currentPace = paceForLaps(currentSegments);
  const pace = secondsPerKmForLap(lap);
  return isThresholdPace(pace) || isComparablePace(lap, currentPace);
}

function isThresholdRecoveryBoundary(lap = {}, referencePace = 0, referenceHr = 0) {
  const duration = numberOrZero(lap.durationSeconds);
  const distance = numberOrZero(lap.distanceMeters);
  const pace = secondsPerKmForLap(lap);
  const hr = validHr(lap.avgHr);
  if (!duration) return false;
  if (duration > 420) return false;
  if (distance <= 80 && duration >= 20) return true;
  if (referencePace && pace && pace >= referencePace * 1.35) return true;
  if (referenceHr && hr && referenceHr - hr >= 12 && (!pace || pace >= referencePace * 1.15)) return true;
  return distance <= 350 && duration >= 45 && duration <= 300 && (!pace || pace >= 420);
}

function hasFutureThresholdWorkStart(laps, startIndex) {
  for (let index = startIndex; index < laps.length; index += 1) {
    if (isThresholdWorkStart(laps, index)) return true;
  }
  return false;
}

function isThresholdPace(pace) {
  return pace >= THRESHOLD_PACE_RANGE.minSecPerKm && pace <= THRESHOLD_PACE_RANGE.maxSecPerKm;
}

function isComparablePace(lap = {}, referencePace = 0) {
  const pace = secondsPerKmForLap(lap);
  if (!referencePace || !pace) return false;
  return Math.abs(pace - referencePace) <= Math.max(20, referencePace * THRESHOLD_PACE_RANGE.continuityPct);
}

function isMeaningfulMovingLap(lap = {}) {
  return numberOrZero(lap.durationSeconds) >= 30 && numberOrZero(lap.distanceMeters) >= 100 && secondsPerKmForLap(lap) > 0;
}

function blockFromLaps(type, blockIndex, sourceLaps = []) {
  const durationSeconds = sourceLaps.reduce((sum, lap) => sum + numberOrZero(lap.durationSeconds), 0);
  const distanceMeters = sourceLaps.reduce((sum, lap) => sum + numberOrZero(lap.distanceMeters), 0);
  const hrWeight = sourceLaps.reduce((sum, lap) => sum + (validHr(lap.avgHr) ? numberOrZero(lap.durationSeconds) : 0), 0);
  const hrWeighted = sourceLaps.reduce((sum, lap) => sum + (validHr(lap.avgHr) * numberOrZero(lap.durationSeconds)), 0);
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

function buildStructure(type, workBlocks, recovery, options = {}) {
  const paceValues = workBlocks.map((block) => block.avgPaceSecPerKm).filter(Boolean);
  const hrValues = workBlocks.map((block) => validHr(block.avgHr)).filter(Boolean);
  return {
    structure: type,
    workDistance: type === "distance_repeats" ? options.workDistance : null,
    workDuration: type === "time_repeats" ? options.workDuration : null,
    reps: workBlocks.length,
    recovery,
    confidence: 0.85,
    workLaps: workBlocks.map((block) => ({
      intervalIndex: block.blockIndex,
      name: `Threshold work block ${block.blockIndex}`,
      durationSeconds: block.durationSeconds,
      distanceMeters: block.distanceMeters,
      avgHr: block.avgHr,
      maxHr: block.maxHr,
      rawPayload: {
        sourceLapIndexes: block.sourceLapIndexes,
        syntheticThresholdEffortBlock: true,
      },
    })),
    metrics: {
      avgWorkPace: average(paceValues),
      fastestPace: paceValues.length ? Math.min(...paceValues) : 0,
      slowestPace: paceValues.length ? Math.max(...paceValues) : 0,
      decaySeconds: paceValues.length >= 2 ? paceValues[paceValues.length - 1] - paceValues[0] : 0,
      decayPct: paceValues.length >= 2 && paceValues[0] ? ((paceValues[paceValues.length - 1] - paceValues[0]) / paceValues[0]) * 100 : 0,
      avgWorkHr: average(hrValues),
      hrRecovery: recovery,
    },
    reasons: [
      `${type}:${type === "time_repeats" ? options.workDuration : options.workDistance}`,
      `reps:${workBlocks.length}`,
      options.reason,
      "threshold_effort_blocks",
    ].filter(Boolean),
  };
}

function boundaryLaps(laps, workBlocks, recoveryBlocks, boundary) {
  const assigned = new Set([...workBlocks, ...recoveryBlocks].flatMap((block) => block.sourceLapIndexes).map(String));
  const workIndexes = workBlocks.flatMap((block) => block.sourceLapIndexes);
  const firstWork = Math.min(...workIndexes);
  const lastWork = Math.max(...workIndexes);
  if (!Number.isFinite(firstWork) || !Number.isFinite(lastWork)) return [];

  return laps.filter((lap) => {
    if (assigned.has(String(lap.intervalIndex))) return false;
    if (boundary === "warmup") return lap.intervalIndex < firstWork;
    return lap.intervalIndex > lastWork;
  });
}

function roundToLogicalDuration(duration) {
  const closeBucket = DURATION_BUCKETS.find((bucket) => Math.abs(duration - bucket) <= Math.max(20, bucket * 0.04));
  if (closeBucket) return closeBucket;
  return Math.round(duration / 30) * 30;
}

function roundToLogicalDistance(distance) {
  const closeBucket = DISTANCE_BUCKETS.find((bucket) => Math.abs(distance - bucket) <= Math.max(25, bucket * 0.04));
  if (closeBucket) return closeBucket;
  if (distance >= 1000) return Math.round(distance / 50) * 50;
  return Math.round(distance / 10) * 10;
}

function isStableAround(values = [], target = 0, tolerance = 0) {
  return values.length >= 2 && target > 0 && values.every((value) => Math.abs(value - target) <= tolerance);
}

function paceForLaps(laps = []) {
  const duration = laps.reduce((sum, lap) => sum + numberOrZero(lap.durationSeconds), 0);
  const distance = laps.reduce((sum, lap) => sum + numberOrZero(lap.distanceMeters), 0);
  return paceFromTotals(duration, distance);
}

function avgHrForLaps(laps = []) {
  const values = laps.map((lap) => validHr(lap.avgHr)).filter(Boolean);
  return average(values);
}

function secondsPerKmForLap(lap = {}) {
  return paceFromTotals(lap.durationSeconds, lap.distanceMeters);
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

function median(values = []) {
  const sorted = values.filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function average(values = []) {
  const usable = values.filter((value) => Number.isFinite(value) && value > 0);
  if (!usable.length) return 0;
  return usable.reduce((sum, value) => sum + value, 0) / usable.length;
}

function numberOrZero(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

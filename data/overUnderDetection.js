export function isExplicitOverUnderWorkout(workout = {}) {
  const context = workout.rawPayload?.reviewContext || {};
  const haystack = [
    workout.title,
    workout.workoutType,
    context.trainingGoal,
    context.bulkCategory,
    context.structureText,
    workout.notes,
  ].join(" ").toLowerCase();

  return /(over under|over-under|over\/under|under over|under-over|under\/over|\bu\/o\b|\bu-o\b)/.test(haystack)
    || ["threshold_under_overs", "z2_under_overs", "over_under", "under_over"].includes(String(context.trainingGoal || "").toLowerCase())
    || ["threshold_under_overs", "z2_under_overs", "over_under", "under_over"].includes(String(context.bulkCategory || "").toLowerCase())
    || ["threshold_under_overs", "z2_under_overs", "over_under", "under_over"].includes(String(workout.workoutType || "").toLowerCase());
}

export function detectOverUnderStructure(laps = [], workout = {}) {
  if (!isExplicitOverUnderWorkout(workout)) return null;

  const sourceLaps = laps.map((lap, index) => ({
    ...lap,
    analysisIndex: index,
    intervalIndex: lap.intervalIndex || index + 1,
  }));
  const sequences = detectOverUnderSequences(sourceLaps);
  if (!sequences.length) return null;

  const activeLaps = sequences.flatMap((sequence) => sequence.laps);
  const recoveryLaps = recoveryLapsBetweenSequences(sourceLaps, sequences);
  const overCount = activeLaps.filter((lap) => roleForOverUnderLap(lap, activeLaps) === "over").length;
  const underCount = activeLaps.filter((lap) => roleForOverUnderLap(lap, activeLaps) === "under").length;

  return {
    structure: "over_under",
    workDistance: null,
    workDuration: representativeDuration(activeLaps),
    reps: Math.min(overCount, underCount) || activeLaps.length,
    recovery: representativeDuration(recoveryLaps),
    confidence: 0.82,
    workLaps: activeLaps,
    metrics: emptyMetrics(),
    reasons: [
      "explicit_over_under_context",
      `over_under_sequences:${sequences.length}`,
      `active_laps:${activeLaps.length}`,
    ],
  };
}

export function getOverUnderAnalysisLapRoles(laps = [], workout = {}) {
  const sourceLaps = laps.map((lap, index) => ({
    ...lap,
    analysisIndex: index,
    intervalIndex: lap.intervalIndex || index + 1,
  }));
  const sequences = detectOverUnderSequences(sourceLaps);
  if (!isExplicitOverUnderWorkout(workout) || !sequences.length) {
    return sourceLaps.map((lap) => withRole(lap, "unknown", "no_over_under_pattern"));
  }

  const activeIndexes = new Set();
  const recoveryIndexes = new Set();
  const allActive = sequences.flatMap((sequence) => sequence.laps);
  sequences.forEach((sequence) => {
    sequence.laps.forEach((lap) => activeIndexes.add(lap.analysisIndex));
  });
  recoveryLapsBetweenSequences(sourceLaps, sequences).forEach((lap) => recoveryIndexes.add(lap.analysisIndex));

  const firstActive = Math.min(...activeIndexes);
  const lastActive = Math.max(...activeIndexes);

  return sourceLaps.map((lap) => {
    if (activeIndexes.has(lap.analysisIndex)) {
      return withRole(lap, roleForOverUnderLap(lap, allActive), "explicit_over_under_alternating_pattern");
    }
    if (recoveryIndexes.has(lap.analysisIndex)) return withRole(lap, "recovery", "clear_recovery_between_over_under_sets");
    if (lap.analysisIndex < firstActive) return withRole(lap, "warmup", "before_over_under_pattern");
    if (lap.analysisIndex > lastActive) return withRole(lap, "cooldown", "after_over_under_pattern");
    return withRole(lap, "unknown", "inside_over_under_pattern_gap");
  });
}

function detectOverUnderSequences(laps = []) {
  const sequences = [];
  let index = 0;

  while (index < laps.length) {
    const sequence = collectOverUnderSequence(laps, index);
    if (sequence.laps.length >= 4) {
      sequences.push(sequence);
      index = sequence.endIndex + 1;
      continue;
    }
    index += 1;
  }

  return sequences;
}

function collectOverUnderSequence(laps, startIndex) {
  const first = laps[startIndex];
  if (!isActiveOverUnderSegment(first)) return emptySequence(startIndex);

  const sequence = [first];
  let index = startIndex + 1;

  while (index < laps.length) {
    const lap = laps[index];
    if (!isActiveOverUnderSegment(lap)) break;
    if (isLikelySetRecovery(lap, paceForLaps(sequence))) break;
    if (!hasComparableDuration(lap, sequence)) break;
    if (!keepsAlternatingIntensity([...sequence, lap])) break;
    sequence.push(lap);
    index += 1;
  }

  return {
    laps: sequence.length >= 4 ? sequence : [],
    startIndex,
    endIndex: startIndex + Math.max(0, sequence.length - 1),
  };
}

function keepsAlternatingIntensity(laps = []) {
  if (laps.length < 2) return true;
  const previous = laps[laps.length - 2];
  const current = laps[laps.length - 1];
  const previousPace = secondsPerKmForLap(previous);
  const currentPace = secondsPerKmForLap(current);
  if (!previousPace || !currentPace) return false;

  const ratio = Math.max(previousPace, currentPace) / Math.min(previousPace, currentPace);
  if (ratio < 1.08) return false;

  if (laps.length < 3) return true;
  const beforePreviousPace = secondsPerKmForLap(laps[laps.length - 3]);
  return (previousPace > beforePreviousPace && currentPace < previousPace)
    || (previousPace < beforePreviousPace && currentPace > previousPace);
}

function recoveryLapsBetweenSequences(laps = [], sequences = []) {
  const recovery = [];
  for (let index = 0; index < sequences.length - 1; index += 1) {
    const currentEnd = sequences[index].endIndex;
    const nextStart = sequences[index + 1].startIndex;
    const referencePace = paceForLaps(sequences[index].laps);
    laps.slice(currentEnd + 1, nextStart).forEach((lap) => {
      if (isLikelySetRecovery(lap, referencePace)) recovery.push(lap);
    });
  }
  return recovery;
}

function roleForOverUnderLap(lap, activeLaps = []) {
  const pace = secondsPerKmForLap(lap);
  const medianPace = median(activeLaps.map(secondsPerKmForLap).filter(Boolean));
  return pace && medianPace && pace <= medianPace ? "over" : "under";
}

function isActiveOverUnderSegment(lap = {}) {
  const duration = numberOrZero(lap.durationSeconds);
  const distance = numberOrZero(lap.distanceMeters);
  const pace = secondsPerKmForLap(lap);
  return duration >= 45 && duration <= 300 && distance >= 100 && pace >= 180 && pace <= 420;
}

function isLikelySetRecovery(lap = {}, referencePace = 0) {
  const duration = numberOrZero(lap.durationSeconds);
  const distance = numberOrZero(lap.distanceMeters);
  const pace = secondsPerKmForLap(lap);
  if (!duration || duration > 420) return false;
  if (distance <= 100 && duration >= 20) return true;
  if (referencePace && pace && pace >= referencePace * 1.6) return true;
  return distance <= 220 && duration >= 45 && pace >= 600;
}

function hasComparableDuration(lap = {}, sequence = []) {
  const duration = numberOrZero(lap.durationSeconds);
  const reference = median(sequence.map((item) => numberOrZero(item.durationSeconds)).filter(Boolean));
  if (!duration || !reference) return false;
  return Math.abs(duration - reference) <= Math.max(25, reference * 0.3);
}

function representativeDuration(laps = []) {
  const values = laps.map((lap) => numberOrZero(lap.durationSeconds)).filter(Boolean);
  if (!values.length) return null;
  const value = median(values);
  return Math.round(value / 5) * 5;
}

function paceForLaps(laps = []) {
  const duration = laps.reduce((sum, lap) => sum + numberOrZero(lap.durationSeconds), 0);
  const distance = laps.reduce((sum, lap) => sum + numberOrZero(lap.distanceMeters), 0);
  return paceFromTotals(duration, distance);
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

function median(values = []) {
  const sorted = values.filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function emptySequence(startIndex) {
  return { laps: [], startIndex, endIndex: startIndex };
}

function withRole(lap, analysisRole, analysisRoleReason) {
  return {
    ...lap,
    analysisRole,
    effectiveAnalysisRole: analysisRole,
    analysisRoleReason,
  };
}

function emptyMetrics() {
  return {
    avgWorkPace: 0,
    fastestPace: 0,
    slowestPace: 0,
    decaySeconds: 0,
    decayPct: 0,
    avgWorkHr: 0,
    hrRecovery: null,
  };
}

function numberOrZero(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

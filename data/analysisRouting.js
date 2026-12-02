import { classifyWorkout } from "./analysisClassification.js";
import { getPreferredAnalysisLaps } from "./analysisLaps.js";
import { detectOverUnderStructure, isExplicitOverUnderWorkout } from "./overUnderDetection.js";
import { detectThresholdEffortBlocksFromLaps, thresholdStructureFromEffortBlocks } from "./thresholdEffortBlocks.js";

export const ANALYSIS_ROUTES = {
  Z2_RUN: "z2_run",
  VO2_DISTANCE_REPEATS: "vo2_distance_repeats",
  VO2_TIME_REPEATS: "vo2_time_repeats",
  THRESHOLD_DISTANCE_REPEATS: "threshold_distance_repeats",
  THRESHOLD_TIME_REPEATS: "threshold_time_repeats",
  THRESHOLD_OVER_UNDER: "threshold_over_under",
  RACE_RUN: "race_run",
  RACE_PACE: "race_pace",
  UNSUPPORTED: "unsupported",
};

const DISTANCE_BUCKETS = [200, 300, 400, 500, 600, 800, 1000, 1200, 1600, 2000];
const DURATION_BUCKETS = [120, 180, 240, 300, 360, 480, 600, 720, 900, 1200];
const NON_WORK_ROLES = new Set(["recovery", "rest", "transition", "warmup", "warm-up", "cooldown", "cool-down", "warming_up", "cooling_down"]);

export function getWorkoutAnalysisRoute(workout = {}) {
  const classification = classifyWorkout(workout);
  const lapSelection = getPreferredAnalysisLaps(workout);
  const laps = lapSelection.laps || [];
  const subtype = classification.subtype || inferSubtype(workout, laps);
  const context = routeContext(workout);
  const structure = detectIntervalStructure(laps, workout);
  const reasons = [`lap_source:${lapSelection.source}`, ...structure.reasons];

  if (isManualExcluded(workout)) {
    return routeResult({ workout, classification, lapSelection, subtype, reasons: [...reasons, "manual_exclusion"] });
  }

  if (
    classification.family === "z2"
    && classification.subtype === "run"
    && classification.eligible
  ) {
    return routeResult({
      workout,
      classification,
      lapSelection,
      family: "z2",
      subtype: "run",
      analysisRoute: ANALYSIS_ROUTES.Z2_RUN,
      structure: { structure: "continuous", reasons: [] },
      reasons: [`lap_source:${lapSelection.source}`, "eligible_z2_run", "continuous_z2_run"],
    });
  }

  if (classification.family === "race_pace") {
    return routeResult({workout,classification,lapSelection,family:"race_pace",subtype,analysisRoute:ANALYSIS_ROUTES.RACE_PACE,reasons:[...reasons,"explicit_race_pace"]});
  }
  if (classification.family === "hyrox" && /compromis/i.test(workout.title||"")) {
    return routeResult({workout,classification,lapSelection,family:"hyrox",subtype,reasons:[...reasons,"compromised_training"]});
  }
  if (subtype === "run" && isRaceRun(workout, context, classification)) {
    return routeResult({
      workout,
      classification,
      lapSelection,
      family: "race",
      subtype,
      analysisRoute: ANALYSIS_ROUTES.RACE_RUN,
      reasons: [...reasons, "race_context"],
    });
  }

  if (
    subtype === "run"
    && structure.structure === "over_under"
    && (context.explicitOverUnder || isExplicitOverUnderWorkout(workout))
    && (context.explicitThreshold || classification.family === "threshold")
  ) {
    return routeResult({
      workout,
      classification,
      lapSelection,
      family: "threshold",
      subtype,
      analysisRoute: ANALYSIS_ROUTES.THRESHOLD_OVER_UNDER,
      structure,
      reasons: [...reasons, "threshold_context", "over_under_context"],
    });
  }

  if (subtype === "run" && structure.structure === "distance_repeats") {
    const family = chooseIntervalFamily({ classification, context, structure });
    if (family === "vo2") {
      return routeResult({
        workout,
        classification,
        lapSelection,
        family: "vo2",
        subtype,
        analysisRoute: ANALYSIS_ROUTES.VO2_DISTANCE_REPEATS,
        structure,
        reasons: [...reasons, ...intervalFamilyReasons("vo2", classification, context, structure)],
      });
    }
    if (family === "threshold") {
      return routeResult({
        workout,
        classification,
        lapSelection,
        family: "threshold",
        subtype,
        analysisRoute: ANALYSIS_ROUTES.THRESHOLD_DISTANCE_REPEATS,
        structure,
        reasons: [...reasons, ...intervalFamilyReasons("threshold", classification, context, structure)],
      });
    }
  }

  if (subtype === "run" && structure.structure === "time_repeats") {
    const family = chooseIntervalFamily({ classification, context, structure });
    if (family === "threshold") {
      return routeResult({
        workout,
        classification,
        lapSelection,
        family: "threshold",
        subtype,
        analysisRoute: ANALYSIS_ROUTES.THRESHOLD_TIME_REPEATS,
        structure,
        reasons: [...reasons, ...intervalFamilyReasons("threshold", classification, context, structure)],
      });
    }
    if (family === "vo2") {
      return routeResult({
        workout,
        classification,
        lapSelection,
        family: "vo2",
        subtype,
        analysisRoute: ANALYSIS_ROUTES.VO2_TIME_REPEATS,
        structure,
        reasons: [...reasons, ...intervalFamilyReasons("vo2", classification, context, structure)],
      });
    }
  }

  return routeResult({
    workout,
    classification,
    lapSelection,
    family: classification.family || null,
    subtype,
    structure,
    reasons: [...reasons, "no_supported_route"],
  });
}

export function detectIntervalStructure(laps = [], workout = {}) {
  const workCandidates = laps
    .map((lap, index) => ({ ...lap, originalIndex: index }))
    .filter(isPotentialWorkLap);
  const allCandidates = laps.map((lap, index) => ({ ...lap, originalIndex: index }));
  const context = routeContext(workout);
  const overUnderStructure = context.explicitOverUnder
    ? detectOverUnderStructure(allCandidates, workout)
    : null;
  if (overUnderStructure) return overUnderStructure;

  const expectedReps = expectedRepsFromTitle(workout.title);
  const distancePattern = chooseBestDistancePattern([
    normalizeDistancePattern(dominantDistancePattern(workCandidates), expectedReps, allCandidates),
    normalizeDistancePattern(alternatingDistancePattern(allCandidates), expectedReps, allCandidates),
  ]);
  const timePattern = dominantDurationPattern(workCandidates)
    || alternatingDurationPattern(allCandidates);
  const timeBoutPattern = continuousTimeBoutPattern(allCandidates);

  // Unambiguous standalone distance reps already identify the work independently of pace.
  const timedRepeatTitle = /\b\d+\s*[x×]\s*\d+\s*(?:min|sec)\b/i.test(workout.title || "");
  if (context.explicitThreshold && !timedRepeatTitle && distancePattern?.bucket <= 1200
    && isReliableDistancePattern(distancePattern, timePattern)
    && !shouldPreferTimeBouts(timeBoutPattern, distancePattern)) {
    return buildStructure("distance_repeats", distancePattern, laps);
  }

  const thresholdEffortStructure = context.explicitThreshold
    ? thresholdStructureFromEffortBlocks(detectThresholdEffortBlocksFromLaps(allCandidates))
    : null;
  if (thresholdEffortStructure) return thresholdEffortStructure;

  if (shouldPreferTimeBouts(timeBoutPattern, distancePattern)) {
    return buildStructure("time_repeats", timeBoutPattern, laps);
  }

  if (isReliableDistancePattern(distancePattern, timePattern)) {
    return buildStructure("distance_repeats", distancePattern, laps);
  }

  if (timePattern) {
    return buildStructure("time_repeats", timePattern, laps);
  }

  return {
    structure: null,
    workDistance: null,
    workDuration: null,
    reps: 0,
    recovery: null,
    confidence: 0,
    workLaps: [],
    metrics: emptyRouteMetrics(),
    reasons: ["no_repeat_structure"],
  };
}

function isReliableDistancePattern(distancePattern, timePattern) {
  if (!distancePattern || distancePattern.reps < 3) return false;
  const confidence = Number.isFinite(Number(distancePattern.confidence)) ? Number(distancePattern.confidence) : 1;
  if (confidence < 0.6) return false;

  if (distancePattern.bucket <= 1200) return true;
  if (!timePattern) return true;

  const longTimePattern = numberOrZero(timePattern.bucket) >= 480;
  if (longTimePattern) return false;

  return distancePattern.reps >= timePattern.reps;
}

function shouldPreferTimeBouts(timeBoutPattern, distancePattern) {
  if (!timeBoutPattern || timeBoutPattern.reps < 2) return false;
  if (!distancePattern || distancePattern.reps < 2) return true;
  const medianBoutDuration = numberOrZero(timeBoutPattern.bucket);
  const medianDistanceLapDuration = medianValue(distancePattern.laps.map((lap) => numberOrZero(lap.durationSeconds)));
  if (!medianBoutDuration || !medianDistanceLapDuration) return false;
  return medianBoutDuration >= medianDistanceLapDuration * 1.35;
}

function buildStructure(type, pattern, allLaps) {
  const workLaps = pattern.laps;
  const representativeDistance = type === "distance_repeats"
    ? representativeWorkDistance(workLaps)
    : null;
  const paceValues = workLaps.map(secondsPerKmForLap).filter(Boolean);
  const hrValues = workLaps.map((lap) => validHr(lap.avgHr)).filter(Boolean);
  const recovery = estimateRecoverySeconds(allLaps, workLaps);
  const firstPace = paceValues[0] || 0;
  const lastPace = paceValues[paceValues.length - 1] || 0;
  const decaySeconds = firstPace && lastPace ? lastPace - firstPace : 0;

  return {
    structure: type,
    workDistance: representativeDistance,
    workDuration: type === "time_repeats" ? pattern.bucket : null,
    reps: workLaps.length,
    recovery,
    confidence: pattern.confidence || 0.75,
    workLaps,
    metrics: {
      avgWorkPace: average(paceValues),
      fastestPace: paceValues.length ? Math.min(...paceValues) : 0,
      slowestPace: paceValues.length ? Math.max(...paceValues) : 0,
      decaySeconds,
      decayPct: firstPace && decaySeconds ? (decaySeconds / firstPace) * 100 : 0,
      avgWorkHr: average(hrValues),
      hrRecovery: recovery || null,
    },
    reasons: [`${type}:${pattern.bucket}`, `reps:${workLaps.length}`, pattern.fallbackPattern].filter(Boolean),
  };
}

function representativeWorkDistance(workLaps = []) {
  const distances = workLaps
    .map((lap) => numberOrZero(lap.distanceMeters))
    .filter((distance) => distance > 0)
    .sort((a, b) => a - b);
  if (!distances.length) return null;

  const middle = Math.floor(distances.length / 2);
  const median = distances.length % 2
    ? distances[middle]
    : (distances[middle - 1] + distances[middle]) / 2;

  return roundToLogicalDistance(median);
}

function roundToLogicalDistance(distance) {
  const closeBucket = DISTANCE_BUCKETS.find((bucket) => Math.abs(distance - bucket) <= Math.max(15, bucket * 0.03));
  if (closeBucket) return closeBucket;
  if (distance >= 1000) return Math.round(distance / 50) * 50;
  return Math.round(distance / 10) * 10;
}

function dominantDistancePattern(laps) {
  return dominantBucketPattern(laps, DISTANCE_BUCKETS, (lap) => numberOrZero(lap.distanceMeters), (bucket) => Math.max(75, bucket * 0.2));
}

function chooseBestDistancePattern(patterns = []) {
  const usable = patterns.filter(Boolean);
  if (!usable.length) return null;

  usable.sort((a, b) => (
    b.reps - a.reps
    || (b.confidence || 0) - (a.confidence || 0)
    || (a.avgError || 0) - (b.avgError || 0)
    || a.bucket - b.bucket
  ));
  return usable[0];
}

function normalizeDistancePattern(pattern, expectedReps = 0, allLaps = []) {
  if (!pattern || !pattern.laps?.length) return null;
  let patternLaps = [...pattern.laps].sort((a, b) => numberOrZero(a.originalIndex) - numberOrZero(b.originalIndex));
  patternLaps = refineDistancePatternByDuration(patternLaps);
  patternLaps = retainStandaloneDistanceRepeats(patternLaps, allLaps);
  if (patternLaps.length < 2) return null;

  if (expectedReps && patternLaps.length > expectedReps) {
    patternLaps = selectBestDistanceWindow(patternLaps, expectedReps, allLaps, pattern.bucket);
  }

  const representativeDistance = representativeWorkDistance(patternLaps);
  const values = patternLaps.map((lap) => numberOrZero(lap.distanceMeters)).filter(Boolean);
  const avgError = representativeDistance
    ? average(values.map((value) => Math.abs(value - representativeDistance)))
    : pattern.avgError || 0;

  return {
    ...pattern,
    originalBucket: pattern.bucket,
    bucket: representativeDistance || pattern.bucket,
    laps: patternLaps,
    reps: patternLaps.length,
    avgError,
  };
}

function retainStandaloneDistanceRepeats(patternLaps = [], allLaps = []) {
  if (!allLaps.length) return patternLaps;
  const patternKeys = new Set(patternLaps.map(lapIdentity));
  const retained = patternLaps.filter((lap) => isStandaloneDistanceRepeat(lap, allLaps, patternKeys));
  return retained.length >= 2 ? retained : [];
}

function isStandaloneDistanceRepeat(candidate, allLaps = [], patternKeys = new Set()) {
  const start = numberOrZero(candidate.originalIndex) + 1;
  const referencePace = secondsPerKmForLap(candidate);

  for (let index = start; index < allLaps.length; index += 1) {
    const lap = allLaps[index];
    if (isStandaloneRecoveryBoundary(lap, referencePace)) return true;

    const distanceCandidate = patternKeys.has(lapIdentity(lap));
    const continuousWorkSegment = isMeaningfulWorkSegment(lap)
      && (distanceCandidate || isComparableWorkPace(lap, referencePace));
    if (continuousWorkSegment) return false;
  }

  return true;
}

function refineDistancePatternByDuration(patternLaps) {
  if (patternLaps.length < 4) return patternLaps;
  const durationValues = patternLaps
    .map((lap) => numberOrZero(lap.durationSeconds))
    .filter(Boolean)
    .sort((a, b) => a - b);
  if (durationValues.length < 4) return patternLaps;

  const medianDuration = medianValue(durationValues);
  const tolerance = Math.max(25, medianDuration * 0.14);
  const compact = patternLaps.filter((lap) => Math.abs(numberOrZero(lap.durationSeconds) - medianDuration) <= tolerance);
  return compact.length >= 3 ? compact : patternLaps;
}

function selectBestDistanceWindow(patternLaps, expectedReps, allLaps, bucket) {
  if (!expectedReps || patternLaps.length <= expectedReps) return patternLaps;
  let best = patternLaps.slice(0, expectedReps);
  let bestScore = Number.NEGATIVE_INFINITY;

  for (let start = 0; start <= patternLaps.length - expectedReps; start += 1) {
    const window = patternLaps.slice(start, start + expectedReps);
    const score = scoreDistanceWindow(window, allLaps, bucket);
    if (score > bestScore) {
      best = window;
      bestScore = score;
    }
  }

  return best;
}

function scoreDistanceWindow(window, allLaps, bucket) {
  const distances = window.map((lap) => numberOrZero(lap.distanceMeters)).filter(Boolean);
  const representativeDistance = representativeWorkDistance(window) || bucket;
  const distanceError = average(distances.map((distance) => Math.abs(distance - representativeDistance)));
  let score = 100 - distanceError;

  for (let index = 0; index < window.length - 1; index += 1) {
    const current = window[index];
    const next = window[index + 1];
    const gap = numberOrZero(next.originalIndex) - numberOrZero(current.originalIndex);
    if (gap === 2) score += 6;
    if (hasRecoveryBetween(allLaps, current, next, representativeDistance)) score += 10;
  }

  const firstIndex = numberOrZero(window[0]?.originalIndex);
  const lastIndex = numberOrZero(window[window.length - 1]?.originalIndex);
  if (firstIndex <= 1) score += 3;
  if (lastIndex < allLaps.length - 1) score += 3;
  return score;
}

function hasRecoveryBetween(allLaps, current, next, workDistance) {
  const start = numberOrZero(current.originalIndex) + 1;
  const end = numberOrZero(next.originalIndex);
  return allLaps.slice(start, end).some((lap) => {
    const duration = numberOrZero(lap.durationSeconds);
    const distance = numberOrZero(lap.distanceMeters);
    return duration >= 20 && duration <= 300 && distance <= workDistance * 0.8;
  });
}

function expectedRepsFromTitle(title = "") {
  const match = String(title || "").match(/\b(\d{1,2})\s*[x×]\s*\d/i);
  return match ? numberOrZero(match[1]) : 0;
}

function continuousTimeBoutPattern(laps = []) {
  const bouts = splitIntoHardRecoveryBoundedBouts(laps);

  const multiLapBouts = bouts.filter((bout) => bout.segments.length >= 2);
  if (multiLapBouts.length < 2) return null;

  const durations = multiLapBouts.map((bout) => bout.durationSeconds).sort((a, b) => a - b);
  const representativeDuration = roundToLogicalDuration(medianValue(durations));
  const tolerance = Math.max(25, representativeDuration * 0.08);
  const matching = multiLapBouts.filter((bout) => Math.abs(bout.durationSeconds - representativeDuration) <= tolerance);
  if (matching.length < 2) return null;

  const maxSingleLapDuration = Math.max(...matching.flatMap((bout) => bout.segments.map((lap) => numberOrZero(lap.durationSeconds))));
  if (representativeDuration < maxSingleLapDuration * 1.25) return null;

  return {
    bucket: representativeDuration,
    laps: matching.map(boutToSyntheticLap),
    reps: matching.length,
    confidence: matching.length / Math.max(1, multiLapBouts.length),
    fallbackPattern: `continuous_time_bouts:${matching.map((bout) => Math.round(bout.durationSeconds)).join("/")}`,
  };
}

function splitIntoHardRecoveryBoundedBouts(laps = []) {
  const bouts = [];
  let segments = [];

  laps.forEach((lap) => {
    if (isStandaloneRecoveryBoundary(lap, paceForLaps(segments))) {
      if (segments.length) bouts.push(boutFromSegments(segments));
      segments = [];
      return;
    }

    if (!numberOrZero(lap.durationSeconds) || !numberOrZero(lap.distanceMeters)) return;
    if (!segments.length && !isWorkBoutStart(laps, laps.indexOf(lap))) return;

    const currentPace = paceForLaps(segments);
    if (segments.length && !isComparableWorkPace(lap, currentPace) && isClearRecoveryBoundary(lap, currentPace)) {
      bouts.push(boutFromSegments(segments));
      segments = [];
      return;
    }

    segments.push(lap);
  });

  if (segments.length) bouts.push(boutFromSegments(segments));
  return bouts;
}

function isWorkBoutStart(laps = [], index = 0) {
  const lap = laps[index];
  if (!lap || isStandaloneRecoveryBoundary(lap)) return false;

  if (!isMeaningfulWorkSegment(lap)) return false;

  const next = laps[index + 1];
  if (!next || isStandaloneRecoveryBoundary(next, secondsPerKmForLap(lap))) return false;
  if (!isMeaningfulWorkSegment(next)) return false;
  if (!isComparableWorkPace(next, secondsPerKmForLap(lap))) return false;

  const previous = laps[index - 1];
  const previousPace = previous ? secondsPerKmForLap(previous) : 0;
  if (!previous || isStandaloneRecoveryBoundary(previous)) return true;
  if (!isMeaningfulWorkSegment(previous)) return true;
  if (!previousPace) return true;
  return secondsPerKmForLap(lap) <= previousPace * 0.9;
}

function isMeaningfulWorkSegment(lap = {}) {
  return numberOrZero(lap.durationSeconds) >= 30 && numberOrZero(lap.distanceMeters) >= 100;
}

function boutFromSegments(segments = []) {
  return {
    segments,
    durationSeconds: segments.reduce((sum, lap) => sum + numberOrZero(lap.durationSeconds), 0),
    distanceMeters: segments.reduce((sum, lap) => sum + numberOrZero(lap.distanceMeters), 0),
  };
}

function boutToSyntheticLap(bout, index) {
  const durationSeconds = numberOrZero(bout.durationSeconds);
  const distanceMeters = numberOrZero(bout.distanceMeters);
  const hrValues = bout.segments.map((lap) => validHr(lap.avgHr)).filter(Boolean);
  return {
    intervalIndex: index + 1,
    name: `Work bout ${index + 1}`,
    durationSeconds,
    distanceMeters,
    avgHr: average(hrValues),
    maxHr: Math.max(0, ...bout.segments.map((lap) => validHr(lap.maxHr))),
    originalIndex: numberOrZero(bout.segments[0]?.originalIndex),
    rawPayload: {
      sourceLapIndexes: bout.segments.map((lap) => lap.intervalIndex),
      syntheticAnalysisBlock: true,
    },
  };
}

function roundToLogicalDuration(duration) {
  const closeBucket = DURATION_BUCKETS.find((bucket) => Math.abs(duration - bucket) <= Math.max(20, bucket * 0.04));
  if (closeBucket) return closeBucket;
  return Math.round(duration / 30) * 30;
}

function isClearRecoveryBoundary(lap = {}, referencePace = 0) {
  const duration = numberOrZero(lap.durationSeconds);
  const distance = numberOrZero(lap.distanceMeters);
  const pace = secondsPerKmForLap(lap);
  if (!duration) return false;
  if (duration > 420) return false;
  if (distance <= 80 && duration >= 20) return true;
  if (referencePace && pace && pace >= referencePace * 1.45) return true;
  return distance <= 350 && duration >= 45 && duration <= 300 && (!pace || pace >= 420);
}

function isStandaloneRecoveryBoundary(lap = {}, referencePace = 0) {
  const duration = numberOrZero(lap.durationSeconds);
  const distance = numberOrZero(lap.distanceMeters);
  const pace = secondsPerKmForLap(lap);
  if (!duration) return false;
  if (distance <= 100 && duration >= 20 && duration <= 300) return true;
  if (distance <= 400 && duration >= 45 && duration <= 300 && pace >= 600) return true;
  return Boolean(referencePace && pace && pace >= referencePace * 1.45);
}

function isComparableWorkPace(lap = {}, referencePace = 0) {
  const pace = secondsPerKmForLap(lap);
  if (!referencePace || !pace) return false;
  return Math.abs(pace - referencePace) <= Math.max(20, referencePace * 0.1);
}

function paceForLaps(laps = []) {
  const duration = laps.reduce((sum, lap) => sum + numberOrZero(lap.durationSeconds), 0);
  const distance = laps.reduce((sum, lap) => sum + numberOrZero(lap.distanceMeters), 0);
  if (!duration || !distance) return 0;
  return duration / (distance / 1000);
}

function alternatingDistancePattern(laps) {
  const usable = laps.filter((lap) => numberOrZero(lap.durationSeconds) > 0 && numberOrZero(lap.distanceMeters) > 0);
  if (usable.length < 5) return null;

  const patterns = DISTANCE_BUCKETS
    .filter((bucket) => bucket <= 1200)
    .map((bucket) => {
      const tolerance = Math.max(75, bucket * 0.2);
      const matching = usable.filter((lap) => Math.abs(numberOrZero(lap.distanceMeters) - bucket) <= tolerance);
      const recovered = matching.filter((lap) => hasRecoveryNeighbor(usable, lap, bucket));
      return {
        bucket,
        laps: recovered,
        reps: recovered.length,
        confidence: recovered.length / Math.max(1, matching.length),
      };
    })
    .filter((pattern) => pattern.reps >= 3);

  if (!patterns.length) return null;
  patterns.sort((a, b) => b.reps - a.reps || a.bucket - b.bucket);
  return {
    ...patterns[0],
    fallbackPattern: "alternating_distance_repeats",
  };
}

function hasRecoveryNeighbor(laps, workLap, workDistance) {
  const workIndex = laps.indexOf(workLap);
  const neighbors = [laps[workIndex - 1], laps[workIndex + 1]].filter(Boolean);
  return neighbors.some((lap) => {
    const duration = numberOrZero(lap.durationSeconds);
    const distance = numberOrZero(lap.distanceMeters);
    return duration >= 20 && duration <= 240 && distance <= workDistance * 0.75;
  });
}

function dominantDurationPattern(laps) {
  return dominantBucketPattern(laps, DURATION_BUCKETS, (lap) => numberOrZero(lap.durationSeconds), (bucket) => Math.max(20, bucket * 0.15));
}

function alternatingDurationPattern(laps) {
  const usable = laps.filter((lap) => numberOrZero(lap.durationSeconds) > 0);
  if (usable.length < 5) return null;

  const patterns = DURATION_BUCKETS
    .map((bucket) => {
      const tolerance = Math.max(20, bucket * 0.15);
      const matching = usable.filter((lap) => Math.abs(numberOrZero(lap.durationSeconds) - bucket) <= tolerance);
      const recovered = matching.filter((lap) => hasShortDurationNeighbor(usable, lap, bucket));
      return {
        bucket,
        laps: recovered,
        reps: recovered.length,
        confidence: recovered.length / Math.max(1, matching.length),
      };
    })
    .filter((pattern) => pattern.reps >= 3);

  if (!patterns.length) return null;
  patterns.sort((a, b) => b.reps - a.reps || b.bucket - a.bucket);
  return {
    ...patterns[0],
    fallbackPattern: "alternating_time_repeats",
  };
}

function hasShortDurationNeighbor(laps, workLap, workDuration) {
  const workIndex = laps.indexOf(workLap);
  const neighbors = [laps[workIndex - 1], laps[workIndex + 1]].filter(Boolean);
  return neighbors.some((lap) => {
    const duration = numberOrZero(lap.durationSeconds);
    return duration >= 20 && duration <= Math.min(300, workDuration * 0.6);
  });
}

function dominantBucketPattern(laps, buckets, valueForLap, toleranceForBucket) {
  const patterns = buckets.map((bucket) => {
    const tolerance = toleranceForBucket(bucket);
    const matching = laps.filter((lap) => {
      const value = valueForLap(lap);
      return value && Math.abs(value - bucket) <= tolerance;
    });
    const values = matching.map(valueForLap).filter(Boolean);
    const avgError = average(values.map((value) => Math.abs(value - bucket)));
    return { bucket, laps: matching, reps: matching.length, avgError };
  }).filter((pattern) => pattern.reps >= 2);

  if (!patterns.length) return null;
  patterns.sort((a, b) => b.reps - a.reps || a.avgError - b.avgError || a.bucket - b.bucket);
  return patterns[0];
}

function medianValue(values = []) {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function chooseIntervalFamily({ classification, context, structure }) {
  if (context.explicitVo2 || classification.family === "vo2") return "vo2";
  if (context.explicitThreshold || classification.family === "threshold") return "threshold";

  const pace = structure.metrics.avgWorkPace || 0;
  const distance = numberOrZero(structure.workDistance);
  const duration = numberOrZero(structure.workDuration);
  const reps = numberOrZero(structure.reps);
  const recovery = numberOrZero(structure.recovery);

  if (distance && distance <= 800 && (pace <= 245 || reps >= 5 || recovery >= 30)) return "vo2";
  if (distance >= 1000 && pace >= 250 && pace <= 295) return "threshold";
  if (duration >= 480 && pace >= 250 && pace <= 300) return "threshold";
  if (distance >= 1000 && reps <= 6) return "threshold";
  if (distance && distance <= 800) return "vo2";
  if (duration >= 480) return "threshold";
  return null;
}

function intervalFamilyReasons(family, classification, context, structure) {
  const reasons = [];
  if (family === "vo2") {
    if (context.explicitVo2 || classification.family === "vo2") reasons.push("vo2_context");
    if (numberOrZero(structure.workDistance) <= 800) reasons.push("short_fast_repeats");
  }
  if (family === "threshold") {
    if (context.explicitThreshold || classification.family === "threshold") reasons.push("threshold_context");
    if (numberOrZero(structure.workDistance) >= 1000) reasons.push("longer_repeats");
    if (numberOrZero(structure.workDuration) >= 480) reasons.push("long_time_repeats");
  }
  return reasons;
}

function routeResult({ workout, classification, lapSelection, family = null, subtype = null, analysisRoute = ANALYSIS_ROUTES.UNSUPPORTED, structure = {}, reasons = [] }) {
  return {
    family,
    subtype,
    structure: structure.structure || null,
    workDistance: structure.workDistance || null,
    workDuration: structure.workDuration || null,
    reps: structure.reps || 0,
    recovery: structure.recovery || null,
    confidence: structure.confidence || 0,
    analysisRoute,
    lapSource: lapSelection.source,
    lapCount: lapSelection.laps.length,
    classification,
    workLaps: structure.workLaps || [],
    metrics: structure.metrics || emptyRouteMetrics(),
    reasons: [...new Set(reasons.filter(Boolean))],
    title: workout.title || "",
  };
}

function routeContext(workout) {
  const context = workout.rawPayload?.reviewContext || {};
  const haystack = [
    workout.title,
    workout.workoutType,
    context.trainingGoal,
    context.bulkCategory,
    context.structureText,
    workout.notes,
  ].join(" ").toLowerCase();

  return {
    explicitVo2: /(vo2|v02|vo2max|vo2 max|norwegian|norweigan|4x4|4\s*x\s*4)/.test(haystack)
      || context.trainingGoal === "vo2max"
      || workout.workoutType === "vo2max",
    explicitThreshold: /(threshold|treshold|drempel|\btempo\b|over under|over-under|over\/under)/.test(haystack)
      || context.trainingGoal === "threshold"
      || workout.workoutType === "threshold",
    explicitOverUnder: isExplicitOverUnderWorkout(workout),
    race: /(wedstrijd|race|rotterdam|utrecht|maastricht|berlijn|hyrox duo open)/.test(haystack)
      || context.trainingGoal === "race"
      || String(context.bulkCategory || "").toLowerCase().includes("race"),
  };
}

function isRaceRun(workout, context, classification) {
  return workout.sport === "running" && (context.race || classification.family === "race");
}

function isManualExcluded(workout) {
  const context = workout.rawPayload?.reviewContext || {};
  return Boolean(context.excludeFromAnalysis || context.reviewStatus === "excluded" || context.dataCheckStatus === "excluded");
}

function inferSubtype(workout, laps) {
  if (workout.sport === "running" || laps.some((lap) => lap.exerciseType === "run")) return "run";
  if (workout.sport === "cycling" || laps.some((lap) => lap.exerciseType === "bike_erg")) return "bike";
  if (laps.some((lap) => lap.exerciseType === "ski_erg")) return "ski";
  if (laps.some((lap) => lap.exerciseType === "row_erg")) return "row";
  return null;
}

function isPotentialWorkLap(lap = {}) {
  const role = normalizedText(lap.lapRole || "work");
  if (NON_WORK_ROLES.has(role)) return false;
  return numberOrZero(lap.durationSeconds) > 0 && (numberOrZero(lap.distanceMeters) > 0 || secondsPerKmForLap(lap) > 0);
}

function estimateRecoverySeconds(allLaps, workLaps) {
  const workKeys = new Set(workLaps.map(lapIdentity));
  const recoveries = allLaps
    .filter((lap) => !workKeys.has(lapIdentity(lap)))
    .filter((lap) => {
      const role = normalizedText(lap.lapRole);
      return NON_WORK_ROLES.has(role) || numberOrZero(lap.durationSeconds) <= 180;
    })
    .map((lap) => numberOrZero(lap.durationSeconds))
    .filter((seconds) => seconds >= 15 && seconds <= 600)
    .sort((a, b) => a - b);
  if (!recoveries.length) return null;
  return recoveries[Math.floor(recoveries.length / 2)];
}

function lapIdentity(lap = {}) {
  return [
    lap.intervalIndex,
    numberOrZero(lap.startOffsetSeconds),
    numberOrZero(lap.durationSeconds),
    Math.round(numberOrZero(lap.distanceMeters)),
    lap.name || "",
  ].join(":");
}

function secondsPerKmForLap(lap = {}) {
  const duration = numberOrZero(lap.durationSeconds);
  const distance = numberOrZero(lap.distanceMeters);
  if (!duration || !distance) return 0;
  return duration / (distance / 1000);
}

function validHr(value) {
  const hr = numberOrZero(value);
  return hr >= 35 && hr <= 230 ? hr : 0;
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

function normalizedText(value) {
  return String(value || "").trim().toLowerCase();
}

function emptyRouteMetrics() {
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

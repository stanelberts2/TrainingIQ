import { ANALYSIS_ROUTES, getWorkoutAnalysisRoute } from "./analysisRouting.js";
import { getHistoricalComparableWorkouts } from "./historicalComparableWorkouts.js";
import { getThresholdAnalysisMetrics } from "./thresholdMetrics.js";
import { getVo2AnalysisMetrics } from "./vo2Metrics.js";

const SUPPORTED_ROUTES = new Set([
  ANALYSIS_ROUTES.VO2_DISTANCE_REPEATS,
  ANALYSIS_ROUTES.THRESHOLD_DISTANCE_REPEATS,
  ANALYSIS_ROUTES.THRESHOLD_TIME_REPEATS,
]);

const DEFAULT_BASELINE_LIMIT = 3;

export function getIntervalProgress(selectedWorkout = {}, workouts = [], options = {}) {
  const selectedRoute = getWorkoutAnalysisRoute(selectedWorkout);
  const historical = getHistoricalComparableWorkouts(selectedWorkout, workouts, options);
  const exactHistorical = historical.exact || [];
  const baselineSessions = exactHistorical.slice(0, positiveNumber(options.baselineLimit) || DEFAULT_BASELINE_LIMIT);
  const comparisonKey = exactHistorical[0]?.comparisonKey || routeComparisonKey(selectedRoute);
  const selectedMetrics = metricsForWorkout(selectedWorkout, selectedRoute);
  const baselineMetrics = baselineSessions.map((item) => ({
    workoutId: item.id,
    workout: item.workout || item,
    metrics: metricsForWorkout(item.workout || item, getWorkoutAnalysisRoute(item.workout || item)),
  }));

  return {
    status: progressStatus(exactHistorical.length),
    route: selectedRoute.analysisRoute,
    comparisonKey,
    supported: SUPPORTED_ROUTES.has(selectedRoute.analysisRoute),
    historical: {
      availableExact: exactHistorical.length,
      baselineSessionsUsed: baselineSessions.length,
      workoutIds: baselineSessions.map((item) => item.id),
    },
    metrics: {
      avgWorkPace: paceMetric(selectedMetrics, baselineMetrics),
      avgWorkHr: hrMetric(selectedMetrics, baselineMetrics),
      paceDecay: decayMetric(selectedMetrics, baselineMetrics),
    },
    debug: {
      baselineWorkouts: baselineMetrics.slice(0, DEFAULT_BASELINE_LIMIT).map(baselineDebugItem),
    },
  };
}

function metricsForWorkout(workout, route) {
  if (route.analysisRoute === ANALYSIS_ROUTES.VO2_DISTANCE_REPEATS) {
    return getVo2AnalysisMetrics(workout, route);
  }
  if (
    route.analysisRoute === ANALYSIS_ROUTES.THRESHOLD_DISTANCE_REPEATS
    || route.analysisRoute === ANALYSIS_ROUTES.THRESHOLD_TIME_REPEATS
  ) {
    return getThresholdAnalysisMetrics(workout, route);
  }
  return null;
}

function paceMetric(selectedMetrics, baselineMetrics) {
  const selected = validPositive(selectedMetrics?.avgWorkPace);
  const baselineValues = baselineMetricValues(baselineMetrics, "avgWorkPace", validPositive);
  const baseline = average(baselineValues);
  if (!selected || !baseline) {
    return unavailableMetric(selected ? { selectedSecPerKm: selected } : {});
  }

  const delta = selected - baseline;
  return {
    status: "available",
    selectedSecPerKm: selected,
    baselineSecPerKm: baseline,
    historicalSampleCount: baselineValues.length,
    deltaSecPerKm: delta,
    deltaPercent: (delta / baseline) * 100,
  };
}

function hrMetric(selectedMetrics, baselineMetrics) {
  const selected = validHr(selectedMetrics?.avgWorkHr);
  const baselineValues = baselineMetricValues(baselineMetrics, "avgWorkHr", validHr);
  const baseline = average(baselineValues);
  if (!selected || !baseline) {
    return unavailableMetric(selected ? { selectedBpm: selected } : {});
  }

  return {
    status: "available",
    selectedBpm: selected,
    baselineBpm: baseline,
    historicalSampleCount: baselineValues.length,
    deltaBpm: selected - baseline,
  };
}

function decayMetric(selectedMetrics, baselineMetrics) {
  const selected = validNumber(selectedMetrics?.decayPct);
  const baselineValues = baselineMetricValues(baselineMetrics, "decayPct", validNumber);
  const baseline = average(baselineValues);
  if (selected === null || baseline === null) {
    return unavailableMetric(selected === null ? {} : { selectedPercent: selected });
  }

  return {
    status: "available",
    selectedPercent: selected,
    baselinePercent: baseline,
    historicalSampleCount: baselineValues.length,
    deltaPercentagePoints: selected - baseline,
  };
}

function baselineMetricValues(baselineMetrics, key, validator) {
  return baselineMetrics
    .map((item) => validator(item.metrics?.[key]))
    .filter((value) => value !== null);
}

function unavailableMetric(extra = {}) {
  return {
    status: "unavailable",
    ...extra,
  };
}

function baselineDebugItem(item = {}) {
  const workout = item.workout || {};
  const metrics = item.metrics || {};
  const workLaps = Array.isArray(metrics.workLaps) ? metrics.workLaps : [];
  return {
    id: item.workoutId || workout.id || "",
    date: workout.date || "",
    title: workout.title || workout.name || "Workout",
    avgWorkHr: validHr(metrics.avgWorkHr),
    workLapsWithAvgHr: workLaps.filter((lap) => validHr(lap.avgHr)).length,
    workLapCount: workLaps.length,
    decayPct: validNumber(metrics.decayPct),
  };
}

function progressStatus(exactCount) {
  if (exactCount <= 0) return "insufficient_data";
  if (exactCount === 1) return "limited_data";
  return "comparable";
}

function routeComparisonKey(route = {}) {
  if (route.subtype !== "run" || !route.family || !route.structure) return null;
  if (route.structure === "distance_repeats" && route.workDistance) {
    return `${route.family}_run_distance_${Math.round(route.workDistance)}`;
  }
  if (route.structure === "time_repeats" && route.workDuration) {
    return `${route.family}_run_time_${Math.round(route.workDuration)}`;
  }
  return null;
}

function average(values = []) {
  const usable = values.filter((value) => Number.isFinite(value));
  if (!usable.length) return null;
  return usable.reduce((sum, value) => sum + value, 0) / usable.length;
}

function validPositive(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function validNumber(value) {
  return Number.isFinite(value) ? value : null;
}

function validHr(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 35 && number <= 230 ? number : null;
}

function positiveNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

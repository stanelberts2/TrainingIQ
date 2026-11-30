import { ANALYSIS_ROUTES, getWorkoutAnalysisRoute } from "./analysisRouting.js";
import { getThresholdAnalysisMetrics } from "./thresholdMetrics.js";
import { getVo2AnalysisMetrics } from "./vo2Metrics.js";
import { getWorkoutComparability } from "./workoutComparability.js";

const DEFAULT_MAX_AGE_DAYS = 183;
const SUPPORTED_ROUTES = new Set([
  ANALYSIS_ROUTES.VO2_DISTANCE_REPEATS,
  ANALYSIS_ROUTES.THRESHOLD_DISTANCE_REPEATS,
  ANALYSIS_ROUTES.THRESHOLD_TIME_REPEATS,
]);

export function getIntervalPeriodProgress(selectedWorkout = {}, workouts = [], options = {}) {
  const maxAgeDays = positiveNumber(options.maxAgeDays) || DEFAULT_MAX_AGE_DAYS;
  const selectedDate = dateOnly(selectedWorkout.date);
  const route = getWorkoutAnalysisRoute(selectedWorkout);
  const comparisonKey = routeComparisonKey(route);
  const earliestDate = selectedDate ? addDays(selectedDate, -maxAgeDays) : null;

  if (!selectedDate || !SUPPORTED_ROUTES.has(route.analysisRoute)) {
    return unavailableResult("unsupported", selectedWorkout, route, comparisonKey, maxAgeDays, selectedDate, earliestDate);
  }

  const candidatesById = new Map([
    ...(workouts || []),
    selectedWorkout,
  ].filter((workout) => workout && workout.id).map((workout) => [workout.id, workout]));

  const sessions = Array.from(candidatesById.values())
    .filter((candidate) => candidate && candidate.id)
    .filter((candidate) => {
      const candidateDate = dateOnly(candidate.date);
      if (!candidateDate) return false;
      return candidateDate <= selectedDate && candidateDate >= earliestDate;
    })
    .map((candidate) => exactSession(selectedWorkout, candidate))
    .filter(Boolean)
    .sort(byDateAsc);

  const status = progressStatus(sessions.length);
  const groups = groupedSessions(sessions);

  return {
    status,
    route: route.analysisRoute,
    comparisonKey,
    period: {
      startDate: earliestDate ? isoDate(earliestDate) : null,
      endDate: selectedDate ? isoDate(selectedDate) : null,
      lookbackDays: maxAgeDays,
    },
    sessions,
    groups: {
      baseline: {
        workoutIds: groups.baseline.map((session) => session.id),
      },
      recent: {
        workoutIds: groups.recent.map((session) => session.id),
      },
    },
    metrics: status === "insufficient_data"
      ? unavailableMetrics(groups)
      : {
        avgWorkPace: paceMetric(groups.baseline, groups.recent),
        avgWorkHr: hrMetric(groups.baseline, groups.recent),
        paceDecay: decayMetric(groups.baseline, groups.recent),
      },
  };
}

function exactSession(selectedWorkout, candidate) {
  const comparison = getWorkoutComparability(selectedWorkout, candidate);
  if (comparison.level !== "exact") return null;

  const route = getWorkoutAnalysisRoute(candidate);
  if (!SUPPORTED_ROUTES.has(route.analysisRoute)) return null;
  const metrics = metricsForWorkout(candidate, route);
  if (!metrics) return null;

  return {
    id: candidate.id,
    date: candidate.date || "",
    title: candidate.title || "",
    route: route.analysisRoute,
    comparisonKey: comparison.key || routeComparisonKey(route),
    avgWorkPace: validPositive(metrics.avgWorkPace),
    avgWorkHr: validHr(metrics.avgWorkHr),
    paceDecay: validNumber(metrics.decayPct),
    metrics,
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

function groupedSessions(sessions = []) {
  if (sessions.length >= 6) {
    return {
      baseline: sessions.slice(0, 3),
      recent: sessions.slice(-3),
    };
  }

  if (sessions.length >= 4) {
    return {
      baseline: sessions.slice(0, 2),
      recent: sessions.slice(-2),
    };
  }

  if (sessions.length === 3) {
    return {
      baseline: sessions.slice(0, 1),
      recent: sessions.slice(-1),
    };
  }

  return {
    baseline: [],
    recent: [],
  };
}

function paceMetric(baselineSessions, recentSessions) {
  const baselineValues = metricValues(baselineSessions, "avgWorkPace", validPositive);
  const recentValues = metricValues(recentSessions, "avgWorkPace", validPositive);
  const baseline = average(baselineValues);
  const recent = average(recentValues);
  if (!baseline || !recent) {
    return unavailableMetric(baselineValues.length, recentValues.length);
  }

  const delta = recent - baseline;
  return {
    status: "available",
    baselineSecPerKm: baseline,
    recentSecPerKm: recent,
    deltaSecPerKm: delta,
    deltaPercent: (delta / baseline) * 100,
    baselineSampleCount: baselineValues.length,
    recentSampleCount: recentValues.length,
  };
}

function hrMetric(baselineSessions, recentSessions) {
  const baselineValues = metricValues(baselineSessions, "avgWorkHr", validHr);
  const recentValues = metricValues(recentSessions, "avgWorkHr", validHr);
  const baseline = average(baselineValues);
  const recent = average(recentValues);
  if (!baseline || !recent) {
    return unavailableMetric(baselineValues.length, recentValues.length);
  }

  return {
    status: "available",
    baselineBpm: baseline,
    recentBpm: recent,
    deltaBpm: recent - baseline,
    baselineSampleCount: baselineValues.length,
    recentSampleCount: recentValues.length,
  };
}

function decayMetric(baselineSessions, recentSessions) {
  const baselineValues = metricValues(baselineSessions, "paceDecay", validNumber);
  const recentValues = metricValues(recentSessions, "paceDecay", validNumber);
  const baseline = average(baselineValues);
  const recent = average(recentValues);
  if (baseline === null || recent === null) {
    return unavailableMetric(baselineValues.length, recentValues.length);
  }

  return {
    status: "available",
    baselinePercent: baseline,
    recentPercent: recent,
    deltaPercentagePoints: recent - baseline,
    baselineSampleCount: baselineValues.length,
    recentSampleCount: recentValues.length,
  };
}

function unavailableMetrics(groups) {
  return {
    avgWorkPace: unavailableMetric(
      metricValues(groups.baseline, "avgWorkPace", validPositive).length,
      metricValues(groups.recent, "avgWorkPace", validPositive).length,
    ),
    avgWorkHr: unavailableMetric(
      metricValues(groups.baseline, "avgWorkHr", validHr).length,
      metricValues(groups.recent, "avgWorkHr", validHr).length,
    ),
    paceDecay: unavailableMetric(
      metricValues(groups.baseline, "paceDecay", validNumber).length,
      metricValues(groups.recent, "paceDecay", validNumber).length,
    ),
  };
}

function metricValues(sessions = [], key, validator) {
  return sessions
    .map((session) => validator(session[key]))
    .filter((value) => value !== null);
}

function unavailableMetric(baselineSampleCount = 0, recentSampleCount = 0) {
  return {
    status: "unavailable",
    baselineSampleCount,
    recentSampleCount,
  };
}

function unavailableResult(status, selectedWorkout, route, comparisonKey, lookbackDays, selectedDate, earliestDate) {
  return {
    status,
    route: route.analysisRoute,
    comparisonKey,
    period: {
      startDate: earliestDate ? isoDate(earliestDate) : null,
      endDate: selectedDate ? isoDate(selectedDate) : dateString(selectedWorkout.date),
      lookbackDays,
    },
    sessions: [],
    groups: {
      baseline: { workoutIds: [] },
      recent: { workoutIds: [] },
    },
    metrics: unavailableMetrics({ baseline: [], recent: [] }),
  };
}

function progressStatus(totalSessions) {
  if (totalSessions < 3) return "insufficient_data";
  if (totalSessions < 5) return "limited_data";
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

function byDateAsc(a, b) {
  return dateOnly(a.date) - dateOnly(b.date);
}

function dateOnly(value) {
  if (!value) return null;
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function addDays(date, days) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

function dateString(value) {
  return value ? String(value).slice(0, 10) : null;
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

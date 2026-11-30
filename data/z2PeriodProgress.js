import { ANALYSIS_ROUTES, getWorkoutAnalysisRoute } from "./analysisRouting.js";
import { getPreferredAnalysisLaps } from "./analysisLaps.js";

const DEFAULT_MAX_AGE_DAYS = 183;
const DEFAULT_DURATION_TOLERANCE_PCT = 20;

export function getZ2PeriodProgress(selectedWorkout = {}, workouts = [], options = {}) {
  const selectedRoute = getWorkoutAnalysisRoute(selectedWorkout);
  if (selectedRoute.analysisRoute !== ANALYSIS_ROUTES.Z2_RUN) {
    return unsupportedResult(selectedWorkout, selectedRoute, options);
  }

  const maxAgeDays = positiveNumber(options.maxAgeDays) || DEFAULT_MAX_AGE_DAYS;
  const durationTolerancePct = positiveNumber(options.durationTolerancePct) || DEFAULT_DURATION_TOLERANCE_PCT;
  const selectedDate = dateOnly(selectedWorkout.date);
  const selectedDurationSec = durationSecondsForWorkout(selectedWorkout);
  const earliestDate = selectedDate ? addDays(selectedDate, -maxAgeDays) : null;
  const minDurationSec = selectedDurationSec * (1 - (durationTolerancePct / 100));
  const maxDurationSec = selectedDurationSec * (1 + (durationTolerancePct / 100));

  if (!selectedDate || !selectedDurationSec) {
    return unsupportedResult(selectedWorkout, selectedRoute, { maxAgeDays, durationTolerancePct });
  }

  const candidatesById = new Map([
    ...(workouts || []),
    selectedWorkout,
  ].filter((workout) => workout && workout.id).map((workout) => [workout.id, workout]));

  const sessions = Array.from(candidatesById.values())
    .filter((candidate) => isComparableZ2Run(candidate, selectedDate, earliestDate, minDurationSec, maxDurationSec))
    .map(sessionForWorkout)
    .filter(Boolean)
    .sort(byDateAsc);
  const status = progressStatus(sessions.length);
  const groups = groupedSessions(sessions);

  return {
    status,
    route: selectedRoute.analysisRoute,
    period: {
      startDate: earliestDate ? isoDate(earliestDate) : null,
      endDate: selectedDate ? isoDate(selectedDate) : null,
      lookbackDays: maxAgeDays,
    },
    durationComparison: {
      selectedDurationSec,
      tolerancePct: durationTolerancePct,
      minDurationSec,
      maxDurationSec,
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
        avgPace: paceMetric(groups.baseline, groups.recent),
        avgHr: hrMetric(groups.baseline, groups.recent),
        efficiency: efficiencyMetric(groups.baseline, groups.recent),
        decoupling: decouplingMetric(groups.baseline, groups.recent),
      },
  };
}

function isComparableZ2Run(candidate, selectedDate, earliestDate, minDurationSec, maxDurationSec) {
  const candidateDate = dateOnly(candidate.date);
  if (!candidateDate || candidateDate > selectedDate || candidateDate < earliestDate) return false;
  const route = getWorkoutAnalysisRoute(candidate);
  if (route.analysisRoute !== ANALYSIS_ROUTES.Z2_RUN) return false;
  const durationSec = durationSecondsForWorkout(candidate);
  return durationSec >= minDurationSec && durationSec <= maxDurationSec;
}

function sessionForWorkout(workout) {
  const metrics = getZ2RunMetrics(workout);
  if (!metrics.durationSec || !metrics.distanceM) return null;
  return {
    id: workout.id,
    date: workout.date || "",
    title: workout.title || "",
    durationSec: metrics.durationSec,
    distanceM: metrics.distanceM,
    avgPaceSecPerKm: metrics.avgPaceSecPerKm,
    avgHr: metrics.avgHr,
    efficiency: metrics.efficiency,
    decouplingPct: metrics.decouplingPct,
    decouplingDebug: metrics.decouplingDebug,
  };
}

function getZ2RunMetrics(workout = {}) {
  const durationSec = durationSecondsForWorkout(workout);
  const distanceM = distanceMetersForWorkout(workout);
  const avgPaceSecPerKm = paceFromTotals(durationSec, distanceM);
  const avgHr = avgHrForWorkout(workout);
  const efficiency = avgHr && durationSec && distanceM
    ? (distanceM / durationSec) / avgHr
    : null;
  const decoupling = decouplingForWorkout(workout);
  return {
    durationSec,
    distanceM,
    avgPaceSecPerKm,
    avgHr,
    efficiency,
    decouplingPct: decoupling.status === "available" ? decoupling.decouplingPct : null,
    decouplingDebug: decoupling,
  };
}

function decouplingForWorkout(workout = {}) {
  const laps = getPreferredAnalysisLaps(workout).laps || [];
  const usable = laps.filter((lap) => (
    numberOrZero(lap.durationSeconds) > 0
    && numberOrZero(lap.distanceMeters) > 0
    && validHr(lap.avgHr)
  ));
  const totalDuration = usable.reduce((sum, lap) => sum + numberOrZero(lap.durationSeconds), 0);
  if (usable.length < 2 || !totalDuration) {
    return {
      status: "unavailable",
      reason: "insufficient_lap_hr_pace_data",
      source: "laps",
      firstHalfValidPoints: 0,
      secondHalfValidPoints: 0,
    };
  }

  const halves = splitLapsByDuration(usable, totalDuration / 2);
  const first = efficiencyForLaps(halves.first);
  const second = efficiencyForLaps(halves.second);
  if (!first || !second) {
    return {
      status: "unavailable",
      reason: "insufficient_half_data",
      source: "laps",
      firstHalfEfficiency: first,
      secondHalfEfficiency: second,
      firstHalfValidPoints: halves.first.length,
      secondHalfValidPoints: halves.second.length,
    };
  }

  return {
    status: "available",
    firstHalfEfficiency: first,
    secondHalfEfficiency: second,
    source: "laps",
    firstHalfValidPoints: halves.first.length,
    secondHalfValidPoints: halves.second.length,
    decouplingPct: ((first - second) / first) * 100,
  };
}

function splitLapsByDuration(laps = [], splitAtSeconds) {
  const first = [];
  const second = [];
  let elapsed = 0;

  laps.forEach((lap) => {
    const duration = numberOrZero(lap.durationSeconds);
    if (!duration) return;
    const distance = numberOrZero(lap.distanceMeters);
    const hr = validHr(lap.avgHr);
    const lapStart = elapsed;
    const lapEnd = elapsed + duration;

    if (lapEnd <= splitAtSeconds) {
      first.push(lap);
    } else if (lapStart >= splitAtSeconds) {
      second.push(lap);
    } else {
      const firstDuration = splitAtSeconds - lapStart;
      const secondDuration = lapEnd - splitAtSeconds;
      first.push({ ...lap, durationSeconds: firstDuration, distanceMeters: distance * (firstDuration / duration), avgHr: hr });
      second.push({ ...lap, durationSeconds: secondDuration, distanceMeters: distance * (secondDuration / duration), avgHr: hr });
    }
    elapsed = lapEnd;
  });

  return { first, second };
}

function efficiencyForLaps(laps = []) {
  const duration = laps.reduce((sum, lap) => sum + numberOrZero(lap.durationSeconds), 0);
  const distance = laps.reduce((sum, lap) => sum + numberOrZero(lap.distanceMeters), 0);
  const hrWeight = laps.reduce((sum, lap) => sum + (validHr(lap.avgHr) ? numberOrZero(lap.durationSeconds) : 0), 0);
  const hrTotal = laps.reduce((sum, lap) => sum + (validHr(lap.avgHr) * numberOrZero(lap.durationSeconds)), 0);
  const avgHr = hrWeight ? hrTotal / hrWeight : null;
  return duration && distance && avgHr ? (distance / duration) / avgHr : null;
}

function groupedSessions(sessions = []) {
  if (sessions.length >= 6) {
    return { baseline: sessions.slice(0, 3), recent: sessions.slice(-3) };
  }
  if (sessions.length >= 4) {
    return { baseline: sessions.slice(0, 2), recent: sessions.slice(-2) };
  }
  if (sessions.length === 3) {
    return { baseline: sessions.slice(0, 1), recent: sessions.slice(-1) };
  }
  return { baseline: [], recent: [] };
}

function paceMetric(baselineSessions, recentSessions) {
  const baselineValues = metricValues(baselineSessions, "avgPaceSecPerKm", validPositive);
  const recentValues = metricValues(recentSessions, "avgPaceSecPerKm", validPositive);
  const baseline = average(baselineValues);
  const recent = average(recentValues);
  if (!baseline || !recent) return unavailableMetric(baselineValues.length, recentValues.length);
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
  const baselineValues = metricValues(baselineSessions, "avgHr", validHr);
  const recentValues = metricValues(recentSessions, "avgHr", validHr);
  const baseline = average(baselineValues);
  const recent = average(recentValues);
  if (!baseline || !recent) return unavailableMetric(baselineValues.length, recentValues.length);
  return {
    status: "available",
    baselineBpm: baseline,
    recentBpm: recent,
    deltaBpm: recent - baseline,
    baselineSampleCount: baselineValues.length,
    recentSampleCount: recentValues.length,
  };
}

function efficiencyMetric(baselineSessions, recentSessions) {
  const baselineValues = metricValues(baselineSessions, "efficiency", validPositive);
  const recentValues = metricValues(recentSessions, "efficiency", validPositive);
  const baseline = average(baselineValues);
  const recent = average(recentValues);
  if (!baseline || !recent) return unavailableMetric(baselineValues.length, recentValues.length);
  const delta = recent - baseline;
  return {
    status: "available",
    baseline,
    recent,
    delta,
    deltaPercent: (delta / baseline) * 100,
    baselineSampleCount: baselineValues.length,
    recentSampleCount: recentValues.length,
  };
}

function decouplingMetric(baselineSessions, recentSessions) {
  const baselineValues = metricValues(baselineSessions, "decouplingPct", validNumber);
  const recentValues = metricValues(recentSessions, "decouplingPct", validNumber);
  const baseline = average(baselineValues);
  const recent = average(recentValues);
  if (baseline === null || recent === null) {
    return {
      status: "unavailable",
      baselinePercent: baseline,
      recentPercent: recent,
      baselineSampleCount: baselineValues.length,
      recentSampleCount: recentValues.length,
    };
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
    avgPace: unavailableMetric(metricValues(groups.baseline, "avgPaceSecPerKm", validPositive).length, metricValues(groups.recent, "avgPaceSecPerKm", validPositive).length),
    avgHr: unavailableMetric(metricValues(groups.baseline, "avgHr", validHr).length, metricValues(groups.recent, "avgHr", validHr).length),
    efficiency: unavailableMetric(metricValues(groups.baseline, "efficiency", validPositive).length, metricValues(groups.recent, "efficiency", validPositive).length),
    decoupling: unavailableMetric(metricValues(groups.baseline, "decouplingPct", validNumber).length, metricValues(groups.recent, "decouplingPct", validNumber).length),
  };
}

function unsupportedResult(selectedWorkout = {}, route = {}, options = {}) {
  const maxAgeDays = positiveNumber(options.maxAgeDays) || DEFAULT_MAX_AGE_DAYS;
  const durationTolerancePct = positiveNumber(options.durationTolerancePct) || DEFAULT_DURATION_TOLERANCE_PCT;
  const selectedDate = dateOnly(selectedWorkout.date);
  const selectedDurationSec = durationSecondsForWorkout(selectedWorkout);
  return {
    status: "unsupported",
    route: route.analysisRoute || null,
    period: {
      startDate: selectedDate ? isoDate(addDays(selectedDate, -maxAgeDays)) : null,
      endDate: selectedDate ? isoDate(selectedDate) : null,
      lookbackDays: maxAgeDays,
    },
    durationComparison: {
      selectedDurationSec,
      tolerancePct: durationTolerancePct,
      minDurationSec: selectedDurationSec ? selectedDurationSec * (1 - (durationTolerancePct / 100)) : null,
      maxDurationSec: selectedDurationSec ? selectedDurationSec * (1 + (durationTolerancePct / 100)) : null,
    },
    sessions: [],
    groups: { baseline: { workoutIds: [] }, recent: { workoutIds: [] } },
    metrics: unavailableMetrics({ baseline: [], recent: [] }),
  };
}

function metricValues(sessions = [], key, validator) {
  return sessions.map((session) => validator(session[key])).filter((value) => value !== null);
}

function unavailableMetric(baselineSampleCount = 0, recentSampleCount = 0) {
  return { status: "unavailable", baselineSampleCount, recentSampleCount };
}

function durationSecondsForWorkout(workout = {}) {
  return numberOrZero(workout.durationSeconds ?? workout.duration_seconds) || numberOrZero(workout.durationMin ?? workout.duration_min) * 60;
}

function distanceMetersForWorkout(workout = {}) {
  const workoutDistance = numberOrZero(workout.distanceMeters ?? workout.distance_meters) || numberOrZero(workout.distanceKm ?? workout.distance_km) * 1000;
  if (workoutDistance) return workoutDistance;
  const laps = getPreferredAnalysisLaps(workout).laps || [];
  return laps.reduce((sum, lap) => sum + numberOrZero(lap.distanceMeters), 0);
}

function avgHrForWorkout(workout = {}) {
  const workoutHr = validHr(workout.avgHr ?? workout.avg_hr);
  if (workoutHr) return workoutHr;
  const laps = getPreferredAnalysisLaps(workout).laps || [];
  const hrWeight = laps.reduce((sum, lap) => sum + (validHr(lap.avgHr) ? numberOrZero(lap.durationSeconds) : 0), 0);
  const hrTotal = laps.reduce((sum, lap) => sum + (validHr(lap.avgHr) * numberOrZero(lap.durationSeconds)), 0);
  return hrWeight ? hrTotal / hrWeight : null;
}

function paceFromTotals(durationSeconds, distanceMeters) {
  const duration = numberOrZero(durationSeconds);
  const distance = numberOrZero(distanceMeters);
  return duration && distance ? duration / (distance / 1000) : null;
}

function progressStatus(totalSessions) {
  if (totalSessions < 3) return "insufficient_data";
  if (totalSessions < 5) return "limited_data";
  return "comparable";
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
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function validHr(value) {
  const hr = Number(value);
  return Number.isFinite(hr) && hr >= 35 && hr <= 230 ? hr : null;
}

function positiveNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function numberOrZero(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

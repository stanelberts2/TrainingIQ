import { getAnalysisLapRoles } from "./analysisLapRoles.js";
import { getWorkoutAnalysisRoute } from "./analysisRouting.js";

export function getVo2AnalysisMetrics(workout = {}, route = null) {
  const effectiveRoute = route || getWorkoutAnalysisRoute(workout);
  const roleSelection = getAnalysisLapRoles(workout, effectiveRoute);
  const workLaps = roleSelection.workLaps.filter(isValidPaceLap);
  const recoveryDurations = roleSelection.recoveryLaps
    .map((lap) => numberOrZero(lap.durationSeconds))
    .filter((duration) => duration > 0);
  const paceValues = workLaps.map(secondsPerKmForLap).filter(Boolean);
  const hrValues = workLaps.map((lap) => validHr(lap.avgHr)).filter(Boolean);
  const distanceMeters = workLaps.reduce((sum, lap) => sum + numberOrZero(lap.distanceMeters), 0);
  const durationSeconds = workLaps.reduce((sum, lap) => sum + numberOrZero(lap.durationSeconds), 0);
  const decay = workLapPaceDecay(workLaps);

  return {
    reps: workLaps.length,
    durationSeconds,
    distanceMeters,
    avgPace: paceFromTotals(durationSeconds, distanceMeters),
    avgWorkPace: paceFromTotals(durationSeconds, distanceMeters),
    fastestPace: paceValues.length ? Math.min(...paceValues) : 0,
    slowestPace: paceValues.length ? Math.max(...paceValues) : 0,
    decaySeconds: decay?.decaySeconds ?? null,
    decayPct: decay?.decayPct ?? null,
    avgWorkHr: hrValues.length ? average(hrValues) : null,
    recoveryCount: recoveryDurations.length,
    avgRecoveryDuration: recoveryDurations.length ? average(recoveryDurations) : null,
    goodReps: workLaps.length,
    workLaps,
    recoveryLaps: roleSelection.recoveryLaps,
    rows: workLaps.map(metricRowForLap),
  };
}

function workLapPaceDecay(workLaps = []) {
  if (workLaps.length < 3) return null;
  const groupSize = Math.floor(workLaps.length / 3);
  if (!groupSize) return null;

  const firstGroup = workLaps.slice(0, groupSize);
  const lastGroup = workLaps.slice(-groupSize);
  const firstPace = paceForGroup(firstGroup);
  const lastPace = paceForGroup(lastGroup);
  if (!firstPace || !lastPace) return null;

  const decaySeconds = lastPace - firstPace;
  return {
    firstGroupPace: firstPace,
    lastGroupPace: lastPace,
    decaySeconds,
    decayPct: (decaySeconds / firstPace) * 100,
  };
}

function paceForGroup(laps = []) {
  const duration = laps.reduce((sum, lap) => sum + numberOrZero(lap.durationSeconds), 0);
  const distance = laps.reduce((sum, lap) => sum + numberOrZero(lap.distanceMeters), 0);
  return paceFromTotals(duration, distance);
}

function metricRowForLap(lap = {}) {
  return {
    intervalIndex: lap.intervalIndex,
    name: lap.name || `Lap ${lap.intervalIndex || "-"}`,
    durationSeconds: numberOrZero(lap.durationSeconds),
    distanceMeters: numberOrZero(lap.distanceMeters),
    paceSecPerKm: secondsPerKmForLap(lap),
    avgHr: validHr(lap.avgHr),
    maxHr: validHr(lap.maxHr),
    status: "Bruikbaar",
  };
}

function isValidPaceLap(lap = {}) {
  return numberOrZero(lap.durationSeconds) > 0 && numberOrZero(lap.distanceMeters) > 0;
}

function paceFromTotals(durationSeconds, distanceMeters) {
  const duration = numberOrZero(durationSeconds);
  const distance = numberOrZero(distanceMeters);
  if (!duration || !distance) return 0;
  return duration / (distance / 1000);
}

function secondsPerKmForLap(lap = {}) {
  return paceFromTotals(lap.durationSeconds, lap.distanceMeters);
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

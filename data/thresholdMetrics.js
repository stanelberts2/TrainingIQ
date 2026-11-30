import { getAnalysisLapRoles } from "./analysisLapRoles.js";
import { getAnalysisBlocks } from "./analysisBlocks.js";
import { getWorkoutAnalysisRoute } from "./analysisRouting.js";

export function getThresholdAnalysisMetrics(workout = {}, route = null) {
  const effectiveRoute = route || getWorkoutAnalysisRoute(workout);
  const roleSelection = getAnalysisLapRoles(workout, effectiveRoute);
  const blockSelection = effectiveRoute.family === "threshold" && effectiveRoute.subtype === "run"
    ? getAnalysisBlocks(workout, effectiveRoute)
    : null;
  const workUnits = (blockSelection?.workBlocks || roleSelection.workLaps).filter(isValidDurationLap);
  const recoveryUnits = blockSelection?.recoveryBlocks || roleSelection.recoveryLaps;
  const paceUnits = workUnits.filter(isValidPaceLap);
  const recoveryDurations = recoveryUnits
    .map((lap) => numberOrZero(lap.durationSeconds))
    .filter((duration) => duration > 0);
  const paceValues = paceUnits.map(secondsPerKmForLap).filter(Boolean);
  const hrValues = workUnits.map((lap) => validHr(lap.avgHr)).filter(Boolean);
  const distanceMeters = paceUnits.reduce((sum, lap) => sum + numberOrZero(lap.distanceMeters), 0);
  const durationSeconds = workUnits.reduce((sum, lap) => sum + numberOrZero(lap.durationSeconds), 0);
  const paceDurationSeconds = paceUnits.reduce((sum, lap) => sum + numberOrZero(lap.durationSeconds), 0);
  const decay = workLapPaceDecay(paceUnits);

  return {
    reps: workUnits.length,
    durationSeconds,
    distanceMeters,
    avgPace: paceFromTotals(paceDurationSeconds, distanceMeters),
    avgWorkPace: paceFromTotals(paceDurationSeconds, distanceMeters),
    fastestPace: paceValues.length ? Math.min(...paceValues) : 0,
    slowestPace: paceValues.length ? Math.max(...paceValues) : 0,
    decaySeconds: decay?.decaySeconds ?? null,
    decayPct: decay?.decayPct ?? null,
    avgWorkHr: hrValues.length ? average(hrValues) : null,
    recoveryCount: recoveryDurations.length,
    avgRecoveryDuration: recoveryDurations.length ? average(recoveryDurations) : null,
    goodBlocks: paceUnits.length,
    paceSpread: paceValues.length ? Math.max(...paceValues) - Math.min(...paceValues) : 0,
    variationPct: variationPct(paceValues),
    workLaps: workUnits,
    recoveryLaps: recoveryUnits,
    reconstructedWorkBlocks: blockSelection?.workBlocks || [],
    rows: workUnits.map(metricRowForLap),
  };
}

function workLapPaceDecay(workLaps = []) {
  if (workLaps.length < 3) return null;
  const groupSize = Math.floor(workLaps.length / 3);
  if (!groupSize) return null;

  const firstPace = paceForGroup(workLaps.slice(0, groupSize));
  const lastPace = paceForGroup(workLaps.slice(-groupSize));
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
    name: lap.name || (lap.type === "work" ? `Block ${lap.blockIndex || "-"}` : `Lap ${lap.intervalIndex || "-"}`),
    durationSeconds: numberOrZero(lap.durationSeconds),
    distanceMeters: numberOrZero(lap.distanceMeters),
    paceSecPerKm: secondsPerKmForLap(lap),
    avgHr: validHr(lap.avgHr),
    maxHr: validHr(lap.maxHr),
    status: numberOrZero(lap.distanceMeters) ? "Bruikbaar" : "Geen betrouwbare afstand",
  };
}

function isValidDurationLap(lap = {}) {
  return numberOrZero(lap.durationSeconds) > 0;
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

function variationPct(values = []) {
  const usable = values.filter((value) => Number.isFinite(value) && value > 0);
  const mean = average(usable);
  if (usable.length < 2 || !mean) return 0;
  const variance = average(usable.map((value) => (value - mean) ** 2));
  return (Math.sqrt(variance) / mean) * 100;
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

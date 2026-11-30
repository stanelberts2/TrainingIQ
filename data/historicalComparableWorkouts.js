import { getWorkoutAnalysisRoute } from "./analysisRouting.js";
import { getWorkoutComparability } from "./workoutComparability.js";

const DEFAULT_MAX_AGE_DAYS = 183;
const DEFAULT_MAX_RESULTS = 20;

export function getHistoricalComparableWorkouts(selectedWorkout = {}, workouts = [], options = {}) {
  const maxAgeDays = positiveNumber(options.maxAgeDays) || DEFAULT_MAX_AGE_DAYS;
  const maxResults = positiveNumber(options.maxResults) || DEFAULT_MAX_RESULTS;
  const selectedDate = dateOnly(selectedWorkout.date);
  const earliestDate = selectedDate ? addDays(selectedDate, -maxAgeDays) : null;

  // Match the central period helper: one observation per stable workout ID, last loaded version wins.
  const uniqueWorkouts = new Map((workouts || []).filter((workout) => workout?.id).map((workout) => [workout.id, workout]));
  const candidates = [...uniqueWorkouts.values()].filter((candidate) => {
    if (!candidate || candidate.id === selectedWorkout.id) return false;
    const candidateDate = dateOnly(candidate.date);
    if (!selectedDate || !candidateDate) return false;
    return candidateDate < selectedDate && candidateDate >= earliestDate;
  });

  const matches = candidates
    .map((candidate) => comparableResult(selectedWorkout, candidate))
    .filter((item) => item.comparisonLevel === "exact" || item.comparisonLevel === "similar");

  const exact = matches
    .filter((item) => item.comparisonLevel === "exact")
    .sort(byDateDesc)
    .slice(0, maxResults);
  const similar = matches
    .filter((item) => item.comparisonLevel === "similar")
    .sort(byDateDesc)
    .slice(0, maxResults);
  const all = [...exact, ...similar].slice(0, maxResults);

  return {
    selectedWorkoutId: selectedWorkout.id || null,
    exact,
    similar,
    all,
    counts: {
      checked: candidates.length,
      exact: exact.length,
      similar: similar.length,
    },
    lookbackDays: maxAgeDays,
  };
}

function comparableResult(selectedWorkout, candidate) {
  const comparison = getWorkoutComparability(selectedWorkout, candidate);
  const route = getWorkoutAnalysisRoute(candidate);
  return {
    id: candidate.id,
    date: candidate.date || "",
    title: candidate.title || "",
    family: route.family || null,
    subtype: route.subtype || null,
    analysisRoute: route.analysisRoute || null,
    structure: route.structure || null,
    workDistance: route.workDistance || null,
    workDuration: route.workDuration || null,
    reps: route.reps || 0,
    comparisonLevel: comparison.level,
    comparisonKey: comparison.key,
    comparisonReasons: comparison.reasons,
    workout: candidate,
  };
}

function byDateDesc(a, b) {
  return dateOnly(b.date) - dateOnly(a.date);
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

function positiveNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

// V1 logbook helpers. No performance classification changes.
export function filterLogbook(workouts, filters = {}) {
  const query = String(filters.query || "").trim().toLocaleLowerCase("nl");
  return workouts.filter(w => {
    const date = String(w.date || "");
    if (filters.from && date < filters.from) return false;
    if (filters.to && date > filters.to) return false;
    if (filters.type && String(w.workoutType || "general") !== filters.type) return false;
    return !query || [w.title, w.notes, w.workoutType].some(v => String(v || "").toLocaleLowerCase("nl").includes(query));
  });
}
export function localDateKey(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth()+1).padStart(2,"0"), String(date.getDate()).padStart(2,"0")].join("-");
}
export function daysUntil(date, today = localDateKey()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return null;
  const n = (Date.parse(date+"T00:00:00Z")-Date.parse(today+"T00:00:00Z"))/86400000;
  return Number.isFinite(n) ? n : null;
}
export function plannedComparison(plan, workouts) {
  const workout = workouts.find(w => String(w.id) === String(plan.completed_workout_id || ""));
  if (!workout) return { workout: null, minutesDelta: null, distanceDelta: null };
  return { workout, minutesDelta: plan.duration_min == null ? null : Number(workout.durationMin || 0)-Number(plan.duration_min), distanceDelta: plan.distance_km == null ? null : Number(workout.distanceKm || 0)-Number(plan.distance_km) };
}

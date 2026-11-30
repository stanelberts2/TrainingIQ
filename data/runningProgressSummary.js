import { getWorkoutAnalysisRoute } from "./analysisRouting.js";
import { getZ2PeriodProgress } from "./z2PeriodProgress.js";
import { getIntervalPeriodProgress } from "./intervalPeriodProgress.js";

const ROUTES = {
  z2: ["z2_run"],
  threshold: ["threshold_distance_repeats", "threshold_time_repeats"],
  vo2: ["vo2_distance_repeats"],
};

export function getRunningProgressSummary(selectedWorkout = {}, workouts = [], options = {}) {
  const lookbackDays = Number.isFinite(options.maxAgeDays) && options.maxAgeDays > 0 ? options.maxAgeDays : 183;
  const end = day(selectedWorkout.date);
  const start = end - lookbackDays * 86400000;
  const candidates = [...new Map([...workouts, selectedWorkout]
    .filter((workout) => workout?.id)
    .map((workout) => [workout.id, workout])).values()]
    .filter((workout) => Number.isFinite(end) && day(workout.date) >= start && day(workout.date) <= end)
    .sort((a, b) => day(b.date) - day(a.date) || Number(b.id === selectedWorkout.id) - Number(a.id === selectedWorkout.id));
  const routed = candidates.map((workout) => ({ workout, route: getWorkoutAnalysisRoute(workout) }));
  const domains = {};
  for (const [family, routes] of Object.entries(ROUTES)) {
    const endpoint = routed.find(({ route }) => route.family === family && route.subtype === "run" && routes.includes(route.analysisRoute));
    if (!endpoint) {
      domains[family] = { status: "unavailable", reason: `no_supported_${family}_sessions` };
      continue;
    }
    const { workout, route } = endpoint;
    // Candidates stay inside the selected analysis date's window; helpers retain their own endpoint window.
    const progress = family === "z2"
      ? getZ2PeriodProgress(workout, candidates, { maxAgeDays: lookbackDays })
      : getIntervalPeriodProgress(workout, candidates, { maxAgeDays: lookbackDays });
    const metrics = progress.metrics || {};
    domains[family] = {
      status: progress.status,
      reason: progress.status === "comparable" ? null : progress.status,
      endpoint: { id: workout.id, date: workout.date, title: workout.title || "" },
      route: progress.route,
      comparisonKey: progress.comparisonKey ?? null,
      structure: route.structure,
      workDistance: route.workDistance ?? null,
      workDuration: route.workDuration ?? null,
      reps: route.reps ?? null,
      period: progress.period,
      ...(family === "z2" ? {
        comparableSessions: progress.sessions.length,
        pace: metric(metrics.avgPace, "SecPerKm"),
        avgHr: metric(metrics.avgHr, "Bpm"),
        efficiency: metric(metrics.efficiency, ""),
        decoupling: metric(metrics.decoupling, "Percent"),
      } : {
        totalExactSessions: progress.sessions.length,
        avgWorkPace: metric(metrics.avgWorkPace, "SecPerKm"),
        avgWorkHr: metric(metrics.avgWorkHr, "Bpm"),
        paceDecay: metric(metrics.paceDecay, "Percent"),
      }),
    };
  }
  return { selectedDate: Number.isFinite(end) ? new Date(end).toISOString().slice(0, 10) : null, lookbackDays, domains };
}

function metric(value = {}, suffix) {
  return {
    ...value,
    status: value.status || "unavailable",
    baseline: value[`baseline${suffix}`] ?? null,
    recent: value[`recent${suffix}`] ?? null,
    baselineN: value.baselineSampleCount ?? 0,
    recentN: value.recentSampleCount ?? 0,
  };
}

function day(value) {
  return value ? Date.parse(`${String(value).slice(0, 10)}T00:00:00Z`) : NaN;
}

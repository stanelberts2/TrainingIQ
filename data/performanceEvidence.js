import { getMetricDefinition, SOURCE_TYPES } from "./metricRegistry.js";
import { getWorkoutAnalysisRoute } from "./analysisRouting.js";
import { getPreferredAnalysisLaps } from "./analysisLaps.js";
import { getWorkoutComparability } from "./workoutComparability.js";
import { getVo2AnalysisMetrics } from "./vo2Metrics.js";
import { getThresholdAnalysisMetrics } from "./thresholdMetrics.js";
import { getZ2PeriodProgress } from "./z2PeriodProgress.js";

export const SOURCE_FAMILIES = Object.freeze(["trainingiq", "raw_activity", "garmin_firstbeat", "strava", "intervals_icu", "lab", "race", "manual"]);
export const EVIDENCE_STATUSES = Object.freeze(["available", "unavailable", "invalid"]);
export const DATA_QUALITY_STATUSES = Object.freeze(["good", "partial", "poor", "unknown"]);

export function createPerformanceEvidence(input) {
  const definition = getMetricDefinition(input.metricId);
  const missing = input.value == null || (typeof input.value === "string" && !input.value.trim());
  const valid = typeof input.value === "number" ? Number.isFinite(input.value) : typeof input.value === "string";
  const status = input.status ?? (missing ? "unavailable" : valid ? "available" : "invalid");
  if (!EVIDENCE_STATUSES.includes(status)) throw new RangeError(`Unknown evidence status: ${status}`);
  const effectiveStatus = status === "available" ? missing ? "unavailable" : valid ? "available" : "invalid" : status;
  const sourceType = input.sourceType ?? definition.sourceType;
  const sourceFamily = input.sourceFamily ?? (sourceType === "device" ? "raw_activity" : sourceType);
  if (!SOURCE_TYPES.includes(sourceType) || !SOURCE_FAMILIES.includes(sourceFamily)) throw new RangeError("Unknown evidence source type/family");
  const quality = input.dataQuality ?? { status: "unknown", reasons: [] };
  if (!DATA_QUALITY_STATUSES.includes(quality.status)) throw new RangeError("Unknown data quality status");
  const source = input.source ?? sourceType;
  return {
    evidenceId: input.evidenceId ?? JSON.stringify([input.athleteId ?? null, input.workoutId ?? null, input.date ?? null, input.metricId, source, sourceFamily, definition.metricVersion]),
    athleteId: input.athleteId ?? null,
    workoutId: input.workoutId ?? null,
    date: input.date ?? null,
    metricId: definition.metricId,
    domain: input.domain ?? definition.domain,
    value: effectiveStatus === "available" ? input.value : null,
    unit: definition.unit,
    measurementType: definition.measurementType,
    source,
    sourceType,
    sourceFamily,
    formulaId: definition.formulaId,
    metricVersion: definition.metricVersion,
    tier: definition.tier,
    dataQuality: structuredClone(quality),
    comparability: input.comparability ? structuredClone(input.comparability) : null,
    uncertainty: input.uncertainty ? structuredClone(input.uncertainty) : null,
    context: input.context ? structuredClone(input.context) : {},
    status: effectiveStatus,
  };
}

export function getWorkoutPerformanceEvidence(workout = {}) {
  const route = getWorkoutAnalysisRoute(workout);
  if (route.subtype !== "run") return [];
  const vo2 = ["vo2_distance_repeats", "vo2_time_repeats"].includes(route.analysisRoute);
  const threshold = ["threshold_distance_repeats", "threshold_time_repeats"].includes(route.analysisRoute);
  const z2 = route.analysisRoute === "z2_run";
  if (!vo2 && !threshold && !z2) return [];
  const selection = getPreferredAnalysisLaps(workout);
  const comparison = z2 ? null : getWorkoutComparability(workout, workout);
  const common = {
    workoutId: workout.id ?? null, date: workout.date ?? null,
    domain: route.family, source: "trainingiq", sourceFamily: "trainingiq",
    comparability: comparison ? { level: comparison.level, key: comparison.key, reasons: comparison.reasons } : null,
    context: { analysisRoute: route.analysisRoute, workoutSource: workout.source ?? null, lapSource: selection.source },
  };
  let mappings;
  let producer;
  if (z2) {
    producer = "getZ2PeriodProgress.sessions";
    const session = getZ2PeriodProgress(workout, [workout]).sessions.find((item) => item.id === workout.id);
    mappings = [["z2_speed_hr_efficiency", session?.efficiency, "efficiency"], ["z2_decoupling", session?.decouplingPct, "decouplingPct"]];
  } else {
    producer = vo2 ? "getVo2AnalysisMetrics" : "getThresholdAnalysisMetrics";
    const metrics = vo2 ? getVo2AnalysisMetrics(workout, route) : getThresholdAnalysisMetrics(workout, route);
    // Legacy helpers use zero for unavailable pace. Real zero decay remains valid.
    mappings = [["avg_work_pace", metrics.avgWorkPace === 0 ? null : metrics.avgWorkPace, "avgWorkPace"],
      ["avg_work_hr", metrics.avgWorkHr, "avgWorkHr"], ["pace_decay", metrics.decayPct, "decayPct"]];
  }
  return mappings.map(([metricId, value, field]) => {
    const reasons = [];
    if (!selection.laps.length) reasons.push("missing_laps");
    if (selection.source === "automatic") reasons.push("automatic_laps");
    if (value == null) reasons.push(metricId === "avg_work_hr" ? "missing_hr" : "metric_unavailable");
    return createPerformanceEvidence({ ...common, metricId, value,
      context: { ...common.context, producer, field },
      dataQuality: { status: reasons.length ? "partial" : "unknown", reasons },
    });
  });
}

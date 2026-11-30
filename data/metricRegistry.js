export const MEASUREMENT_TYPES = Object.freeze(["measured", "derived", "estimated", "predicted", "proprietary"]);
export const SOURCE_TYPES = Object.freeze(["trainingiq", "device", "intervals_icu", "garmin_firstbeat", "strava", "manual", "lab", "race"]);
export const METRIC_TIERS = Object.freeze(["A", "B", "C", "external", "avoid"]);

// Tiers describe provenance, not numerical weights or validated confidence.
const definitions = [
  ["critical_speed", "Critical Speed", "speed_duration", "derived", "m/s", "critical_speed_2param", "trainingiq", "B"],
  ["d_prime", "D prime", "speed_duration", "derived", "m", "critical_speed_2param", "trainingiq", "B"],
  ["race_time", "Race time", "performance", "measured", "s", null, "race", "A"],
  ["work_speed", "Work speed", "performance", "derived", "m/s", "work_distance_over_duration", "trainingiq", "B"],
  ["avg_work_pace", "Avg work pace", "performance", "derived", "s/km", "weighted_work_pace", "trainingiq", "B"],
  ["avg_work_hr", "Avg work HR", "performance", "derived", "bpm", "mean_work_unit_hr", "trainingiq", "B"],
  ["pace_decay", "Pace decay", "durability", "derived", "%", "first_last_third_work_pace", "trainingiq", "B"],
  ["z2_speed_hr_efficiency", "Z2 speed/HR efficiency", "aerobic", "derived", "(m/s)/bpm", "z2_speed_hr", "trainingiq", "B"],
  ["z2_decoupling", "Z2 decoupling", "aerobic", "derived", "%", "z2_half_efficiency_change", "trainingiq", "B"],
];

export const METRIC_REGISTRY = Object.freeze(Object.fromEntries(definitions.map(
  ([metricId, label, domain, measurementType, unit, formulaId, sourceType, tier]) =>
    [metricId, Object.freeze({ metricId, label, domain, measurementType, unit, formulaId, sourceType, tier, metricVersion: 1 })],
)));

export function getMetricDefinition(metricId) {
  if (!Object.hasOwn(METRIC_REGISTRY, metricId)) throw new RangeError(`Unknown metricId: ${metricId}`);
  return METRIC_REGISTRY[metricId];
}

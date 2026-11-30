export const PERFORMANCE_QUALIFICATIONS = Object.freeze(["race", "field_test", "all_out_time_trial", "credible_best_effort"]);

export function isEligibleForCriticalSpeed(performance) {
  return PERFORMANCE_QUALIFICATIONS.includes(performance?.qualification)
    && Number.isFinite(performance?.distanceMeters) && performance.distanceMeters > 0
    && Number.isFinite(performance?.durationSeconds) && performance.durationSeconds > 0
    && performance.status !== "invalid";
}

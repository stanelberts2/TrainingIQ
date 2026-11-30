import { PERFORMANCE_QUALIFICATIONS } from "./performanceQualification.js";
export const CS_QUALIFICATIONS = PERFORMANCE_QUALIFICATIONS;

export function getCriticalSpeed(performances = []) {
  const used = [];
  const excluded = [];
  const seen = new Set();
  for (const [index, performance] of (Array.isArray(performances) ? performances : []).entries()) {
    const reasons = [];
    if (!Number.isFinite(performance?.distanceMeters) || performance.distanceMeters <= 0) reasons.push("invalid_distance");
    if (!Number.isFinite(performance?.durationSeconds) || performance.durationSeconds <= 0) reasons.push("invalid_duration");
    if (!CS_QUALIFICATIONS.includes(performance?.qualification)) reasons.push("ineligible_qualification");
    const keys = performanceKeys(performance);
    if (!reasons.length && keys.some((key) => seen.has(key))) reasons.push("duplicate_performance");
    if (reasons.length) {
      excluded.push({ inputIndex: index, id: performance?.id ?? null, workoutId: performance?.workoutId ?? null, reasons });
      continue;
    }
    keys.forEach((key) => seen.add(key));
    used.push({ id: performance.id ?? null, workoutId: performance.workoutId ?? null,
      date: performance.date ?? null, source: performance.source ?? null, qualification: performance.qualification,
      distanceMeters: performance.distanceMeters, durationSeconds: performance.durationSeconds });
  }
  const result = {
    status: "insufficient_data", csMetersPerSecond: null, csPaceSecondsPerKm: null, dPrimeMeters: null,
    method: used.length < 2 ? null : used.length === 2 ? "two_point" : "linear_regression",
    sampleCount: used.length, performancesUsed: used, performancesExcluded: excluded,
    fit: { slope: null, intercept: null, rSquared: null }, reasons: [],
  };
  if (!Array.isArray(performances)) return { ...result, status: "invalid", reasons: ["invalid_input_list"] };
  if (used.length < 2) return { ...result, reasons: ["insufficient_unique_performances"] };
  const invalid = (reason) => ({ ...result, status: "invalid", reasons: [reason] });
  let slope, intercept, rSquared = null;
  if (used.length === 2) {
    const [a, b] = used;
    const deltaTime = b.durationSeconds - a.durationSeconds;
    if (deltaTime === 0) return invalid("identical_durations");
    slope = (b.distanceMeters - a.distanceMeters) / deltaTime;
    intercept = a.distanceMeters - slope * a.durationSeconds;
  } else {
    const meanTime = used.reduce((sum, p) => sum + p.durationSeconds / used.length, 0);
    const meanDistance = used.reduce((sum, p) => sum + p.distanceMeters / used.length, 0);
    const sxx = used.reduce((sum, p) => sum + (p.durationSeconds - meanTime) ** 2, 0);
    const sxy = used.reduce((sum, p) => sum + (p.durationSeconds - meanTime) * (p.distanceMeters - meanDistance), 0);
    const sst = used.reduce((sum, p) => sum + (p.distanceMeters - meanDistance) ** 2, 0);
    if (!Number.isFinite(sxx) || !Number.isFinite(sxy) || !Number.isFinite(sst)) return invalid("non_finite_fit");
    if (sxx === 0) return invalid("identical_durations");
    if (sst === 0) return invalid("identical_distances");
    slope = sxy / sxx;
    intercept = meanDistance - slope * meanTime;
    const ssr = used.reduce((sum, p) => sum + (p.distanceMeters - (slope * p.durationSeconds + intercept)) ** 2, 0);
    rSquared = 1 - ssr / sst;
    if (!Number.isFinite(rSquared)) return invalid("non_finite_fit");
  }
  if (!Number.isFinite(slope) || slope <= 0) return invalid("invalid_cs");
  if (!Number.isFinite(intercept)) return invalid("invalid_d_prime");
  const pace = 1000 / slope;
  if (!Number.isFinite(pace) || pace <= 0) return invalid("invalid_cs_pace");
  return { ...result, status: used.length === 2 ? "limited_data" : "available",
    csMetersPerSecond: slope, csPaceSecondsPerKm: pace, dPrimeMeters: intercept,
    fit: { slope, intercept, rSquared } };
}

function performanceKeys(performance) {
  const keys = [];
  for (const field of ["id", "workoutId"]) {
    const value = performance?.[field];
    if ((typeof value === "string" && value.trim()) || (typeof value === "number" && Number.isFinite(value))) keys.push(JSON.stringify([field, value]));
  }
  if (!keys.length) keys.push(JSON.stringify(["point", performance?.date ?? null, performance?.distanceMeters, performance?.durationSeconds]));
  return keys;
}

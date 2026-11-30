import { createPerformanceEvidence } from "./performanceEvidence.js";

export function getCriticalSpeedEvidence(result, { athleteId = null, date = null } = {}) {
  const available = ["available", "limited_data"].includes(result?.status)
    && Number.isFinite(result.csMetersPerSecond) && result.csMetersPerSecond > 0 && Number.isFinite(result.dPrimeMeters);
  return [["critical_speed", result?.csMetersPerSecond], ["d_prime", result?.dPrimeMeters]].map(([metricId, value]) =>
    createPerformanceEvidence({ metricId, value: available ? value : null, status: available ? "available" : "unavailable",
      athleteId, date, source: "trainingiq", sourceFamily: "trainingiq",
      evidenceId: JSON.stringify([athleteId, date, metricId, 1, result?.performancesUsed ?? []]),
      dataQuality: { status: available && result.status === "available" ? "unknown" : "partial", reasons: result?.reasons?.length ? result.reasons : available ? result.status === "limited_data" ? ["two_point_fit"] : [] : ["model_unavailable"] },
      context: { method: result?.method ?? null, sampleCount: result?.sampleCount ?? 0,
        fit: result?.fit ?? null, performancesUsed: result?.performancesUsed ?? [], modelStatus: result?.status ?? "unavailable" },
    }));
}

import { isThresholdFitCandidate } from "./thresholdFitEvidence.js";
export const ANALYSIS_LAP_SOURCES = {
  GARMIN_FIT: "garmin_fit",
  INTERVALS_ICU_MANUAL: "intervals_icu_manual",
  STRAVA: "strava",
  AUTOMATIC: "automatic",
  NONE: "none",
};

const INTERVALS_MANUAL_ARRAY_NAMES = new Set([
  "manual_laps",
  "device_laps",
  "garmin_laps",
  "activity_laps",
  "recording_laps",
]);

const INTERVALS_AUTOMATIC_ARRAY_NAMES = new Set([
  "intervals",
  "icu_intervals",
  "work_intervals",
  "laps",
  "lap_data",
  "splits",
  "auto_splits",
]);

const AVG_HR_FIELDS = [
  "avgHr",
  "avg_hr",
  "average_heartrate",
  "averageHeartRate",
  "average_hr",
  "Average Heart Rate",
  "Gemiddelde hartslag",
  "Average HR",
  "Avg HR",
  "hr",
];

const MAX_HR_FIELDS = [
  "maxHr",
  "max_hr",
  "max_heartrate",
  "maxHeartRate",
  "Max Heart Rate",
  "Max. hartslag",
  "Max HR",
];

export function getPreferredAnalysisLaps(workout = {}) {
  const intervalsIcu = collectIntervalsIcuLaps(workout);
  const strava = collectStravaLaps(workout);
  const automatic = collectAutomaticLaps(workout, intervalsIcu, strava);
  const manualIntervalsIcu = intervalsIcu.filter((lap) => isIntervalsIcuManualLap(lap));
  const metadata = buildMetadata(workout, intervalsIcu, strava, automatic);

  if (isThresholdFitCandidate(workout) && Array.isArray(workout.garminThresholdLaps) && workout.garminThresholdLaps.length >= 3) {
    return lapSelection(ANALYSIS_LAP_SOURCES.GARMIN_FIT, workout.garminThresholdLaps, metadata);
  }

  if (manualIntervalsIcu.length) {
    return lapSelection(ANALYSIS_LAP_SOURCES.INTERVALS_ICU_MANUAL, manualIntervalsIcu, metadata);
  }

  if (strava.length) {
    return lapSelection(ANALYSIS_LAP_SOURCES.STRAVA, strava, metadata);
  }

  if (automatic.length) {
    return lapSelection(ANALYSIS_LAP_SOURCES.AUTOMATIC, automatic, metadata);
  }

  return {
    source: ANALYSIS_LAP_SOURCES.NONE,
    laps: [],
    metadata,
    reason: intervalsIcu.length
      ? "Intervals.icu-data is aanwezig, maar manual status is niet betrouwbaar vast te stellen."
      : "Geen bruikbare lapbron gevonden.",
  };
}

export function analysisLapSourceLabel(source) {
  if (source === ANALYSIS_LAP_SOURCES.GARMIN_FIT) return "Garmin FIT · originele laps";
  if (source === ANALYSIS_LAP_SOURCES.INTERVALS_ICU_MANUAL) return "Intervals.icu device/manual kandidaat";
  if (source === "intervals_icu") return "Intervals.icu";
  if (source === ANALYSIS_LAP_SOURCES.STRAVA) return "Strava laps";
  if (source === ANALYSIS_LAP_SOURCES.AUTOMATIC) return "Automatische splits";
  return "Geen lapbron";
}

export function isIntervalsIcuManualLap(lap = {}) {
  const raw = lap.rawPayload || lap.raw_payload || {};
  const source = String(raw.analysisLapSource || raw.source || raw.lapSource || "").toLowerCase();
  const sourceKind = String(raw.intervalsIcuSourceKind || raw.sourceKind || "").toLowerCase();
  const sourceArray = String(raw.intervalsIcuSourceArray || raw.sourceArray || raw.arrayName || "").toLowerCase();
  const manualFlag = raw.manual ?? raw.isManual ?? raw.manualLap ?? raw.is_manual ?? raw.athlete_marked;
  const manualEvidence = String(raw.manualDetection || raw.manualDetectionBasis || raw.manualEvidence || "").toLowerCase();

  if (source === ANALYSIS_LAP_SOURCES.INTERVALS_ICU_MANUAL) return true;
  if (sourceKind === ANALYSIS_LAP_SOURCES.INTERVALS_ICU_MANUAL) return true;
  if (manualEvidence.includes("explicit")) return true;
  if (source === "intervals_icu" && INTERVALS_MANUAL_ARRAY_NAMES.has(sourceArray) && manualEvidence.includes("source_array")) return true;
  if (manualFlag === true || manualFlag === "true" || manualFlag === 1 || manualFlag === "1") return true;
  return false;
}

function lapSelection(source, laps, metadata) {
  return {
    source,
    laps: normalizeSelectedLaps(laps),
    metadata: {
      ...metadata,
      selectedSource: source,
      selectedLapCount: laps.length,
      selectedSourceArray: firstSourceArray(laps),
    },
    reason: "",
  };
}

function buildMetadata(workout, intervalsIcu, strava, automatic) {
  const rawIcu = workout.rawPayload?.intervalsIcu || workout.rawPayload?.intervals_icu || {};
  const manualIntervalsIcu = intervalsIcu.filter((lap) => isIntervalsIcuManualLap(lap));
  const unknownIntervalsIcu = intervalsIcu.filter((lap) => !isIntervalsIcuManualLap(lap));
  return {
    intervalsIcuCount: intervalsIcu.length,
    intervalsIcuManualCount: manualIntervalsIcu.length,
    intervalsIcuUnknownCount: unknownIntervalsIcu.length,
    stravaLapCount: strava.length,
    automaticLapCount: automatic.length,
    intervalsIcuDetailAvailable: Boolean(rawIcu.id || rawIcu.syncedAt || rawIcu.lapDetailStatus || rawIcu.lapArrayOptions?.length || rawIcu.rawStructure),
    intervalsIcuLapDetailStatus: rawIcu.lapDetailStatus || "",
    intervalsIcuSourceArray: rawIcu.lapSourceArray || rawIcu.lapSource || "",
    intervalsIcuSourceKind: rawIcu.lapSourceKind || "",
    intervalsIcuManualDetectionBasis: rawIcu.manualDetectionBasis || "",
    intervalsIcuLapArrayOptions: Array.isArray(rawIcu.lapArrayOptions) ? rawIcu.lapArrayOptions : [],
    intervalsIcuRawStructure: rawIcu.rawStructure || null,
    manualCertainty: manualIntervalsIcu.length ? manualCertaintyForLaps(manualIntervalsIcu) : "none",
  };
}

function collectIntervalsIcuLaps(workout) {
  const fromWorkoutIntervals = (workout.intervals || []).filter((lap) => {
    const raw = lap.rawPayload || {};
    const source = String(raw.analysisLapSource || raw.source || raw.lapSource || "").toLowerCase();
    return source.startsWith("intervals_icu");
  });

  const rawIcu = workout.rawPayload?.intervalsIcu || workout.rawPayload?.intervals_icu || {};
  const rawLaps = [
    ...(Array.isArray(rawIcu.manualLaps) ? rawIcu.manualLaps : []),
    ...(Array.isArray(rawIcu.laps) ? rawIcu.laps : []),
  ];

  return dedupeLaps([...fromWorkoutIntervals, ...rawLaps].map(normalizeLapLike));
}

function collectStravaLaps(workout) {
  return dedupeLaps((workout.intervals || [])
    .filter((lap) => {
      const raw = lap.rawPayload || {};
      const source = String(raw.analysisLapSource || raw.source || raw.lapSource || "").toLowerCase();
      return source === ANALYSIS_LAP_SOURCES.STRAVA
        || source === "strava"
        || Boolean(raw.stravaLapId || raw.id || raw.resource_state);
    })
    .map((lap) => withDefaultSource(lap, ANALYSIS_LAP_SOURCES.STRAVA)));
}

function collectAutomaticLaps(workout, intervalsIcu, strava) {
  const knownKeys = new Set([...intervalsIcu, ...strava].map(lapKey).filter(Boolean));
  const intervalAutomatic = (workout.intervals || [])
    .filter((lap) => !knownKeys.has(lapKey(lap)))
    .filter((lap) => {
      const raw = lap.rawPayload || {};
      const source = String(raw.analysisLapSource || raw.source || raw.lapSource || "").toLowerCase();
      if (source === ANALYSIS_LAP_SOURCES.AUTOMATIC || source.includes("split") || source.includes("fit")) return true;
      return !source && (lap.durationSeconds || lap.distanceMeters);
    })
    .map((lap) => withDefaultSource(lap, ANALYSIS_LAP_SOURCES.AUTOMATIC));

  const rawIcu = workout.rawPayload?.intervalsIcu || workout.rawPayload?.intervals_icu || {};
  const rawAutomatic = Array.isArray(rawIcu.automaticLaps) ? rawIcu.automaticLaps.map(normalizeLapLike) : [];
  return dedupeLaps([...intervalAutomatic, ...rawAutomatic]);
}

function normalizeSelectedLaps(laps) {
  return laps.map((lap, index) => ({
    ...lap,
    intervalIndex: index + 1,
  }));
}

function normalizeLapLike(lap = {}) {
  const rawPayload = lap.rawPayload || lap.raw_payload || {};
  const sourceMetadata = lap.sourceMetadata
    || lap.source_metadata
    || rawPayload.sourceMetadata
    || rawPayload.source_metadata
    || {};
  return {
    intervalIndex: numberOrZero(lap.intervalIndex ?? lap.interval_index ?? lap.lapIndex ?? lap.lap_index ?? lap.index),
    name: String(lap.name || lap.label || `Lap ${lap.intervalIndex || lap.index || ""}`).trim(),
    exerciseType: lap.exerciseType || lap.exercise_type || "",
    lapRole: lap.lapRole || lap.lap_role || lap.role || lap.type || "",
    effortGoal: lap.effortGoal || lap.effort_goal || "",
    startOffsetSeconds: numberOrZero(lap.startOffsetSeconds ?? lap.start_offset_seconds ?? lap.startOffset),
    durationSeconds: numberOrZero(lap.durationSeconds ?? lap.duration_seconds ?? lap.duration),
    distanceMeters: normalizedLapDistance(lap, rawPayload, sourceMetadata),
    avgHr: hrFromKnownFields([lap, rawPayload, sourceMetadata], AVG_HR_FIELDS),
    maxHr: hrFromKnownFields([lap, rawPayload, sourceMetadata], MAX_HR_FIELDS),
    avgPace: String(lap.avgPace || lap.avg_pace || ""),
    sourceMetadata,
    rawPayload: {
      ...rawPayload,
      sourceMetadata,
    },
  };
}

function withDefaultSource(lap, source) {
  return {
    ...lap,
    rawPayload: {
      ...(lap.rawPayload || {}),
      analysisLapSource: (lap.rawPayload || {}).analysisLapSource || source,
    },
  };
}

function dedupeLaps(laps = []) {
  const byKey = new Map();
  laps.forEach((lap, index) => {
    const normalized = normalizeLapLike(lap);
    const key = lapKey(normalized) || `fallback:${index}`;
    if (!byKey.has(key)) byKey.set(key, normalized);
  });
  return Array.from(byKey.values())
    .sort((a, b) => {
      const offsetA = numberOrZero(a.startOffsetSeconds);
      const offsetB = numberOrZero(b.startOffsetSeconds);
      if (offsetA || offsetB) return offsetA - offsetB;
      return numberOrZero(a.intervalIndex) - numberOrZero(b.intervalIndex);
    })
    .map((lap, index) => ({ ...lap, intervalIndex: index + 1 }));
}

function lapKey(lap = {}) {
  const raw = lap.rawPayload || {};
  const sourceId = raw.intervalsIcuLapId || raw.lapId || raw.stravaLapId || raw.id;
  const source = raw.analysisLapSource || raw.source || raw.lapSource || "";
  if (sourceId && source) return `${source}:${sourceId}`;
  const start = numberOrZero(lap.startOffsetSeconds);
  const duration = numberOrZero(lap.durationSeconds);
  const distance = numberOrZero(lap.distanceMeters);
  if (start || duration || distance) return `${source || "unknown"}:${start}:${duration}:${distance}:${lap.name || ""}`;
  return "";
}

function firstSourceArray(laps = []) {
  return laps.map((lap) => lap.rawPayload?.intervalsIcuSourceArray || lap.rawPayload?.sourceArray || "").find(Boolean) || "";
}

function manualCertaintyForLaps(laps = []) {
  const evidences = laps.map((lap) => {
    const raw = lap.rawPayload || {};
    return String(raw.manualDetection || raw.manualDetectionBasis || raw.manualEvidence || "").toLowerCase();
  });
  if (evidences.some((evidence) => evidence.includes("explicit"))) return "explicit";
  if (evidences.some((evidence) => evidence.includes("source_array"))) return "source_array_unverified";
  return "flag_or_legacy";
}

function hrFromKnownFields(sources = [], fields = []) {
  for (const source of sources) {
    if (!source || typeof source !== "object") continue;
    for (const field of fields) {
      const hr = validHr(source[field]);
      if (hr) return hr;
    }
  }
  return null;
}

function validHr(value) {
  const hr = Math.round(numberOrZero(value));
  return hr >= 35 && hr <= 230 ? hr : null;
}

function numberOrZero(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

export function intervalsIcuSourceKind(arrayName = "") {
  const normalized = String(arrayName || "").toLowerCase();
  if (INTERVALS_MANUAL_ARRAY_NAMES.has(normalized)) return ANALYSIS_LAP_SOURCES.INTERVALS_ICU_MANUAL;
  if (INTERVALS_AUTOMATIC_ARRAY_NAMES.has(normalized)) return ANALYSIS_LAP_SOURCES.AUTOMATIC;
  return "";
}

// Legacy Intervals.icu JSON normalizer multiplied every sub-500m value by 1000.
// Recover only clearly impossible running-like speeds with explicit provider provenance;
// do not rescale legitimate meter values or other providers.
function normalizedLapDistance(lap,raw,meta){
 const d=numberOrZero(lap.distanceMeters??lap.distance_meters??lap.distance);
 const t=numberOrZero(lap.durationSeconds??lap.duration_seconds??lap.duration);
 const source=String(raw.source||meta.provider||"").toLowerCase();
 if(source==="intervals_icu"&&d>=1000&&d<500000&&t>0&&d/t>100&&d/1000/t<=15)return d/1000;
 return d;
}

import { isRacePaceWorkout, isCompromisedWorkout } from "./workoutIntent.js";
import { getPreferredAnalysisLaps } from "./analysisLaps.js";

export const Z2_RUN_HR_MAX = 150;
const SUSTAINED_HIGH_HR_SECONDS = 10 * 60;

const FAMILY_VALUES = new Set(["z2", "threshold", "vo2", "vo2max", "hyrox", "race", "race_pace", "strength", "recovery", "general", "excluded"]);

export function classifyWorkout(workout = {}) {
  const context = workout.rawPayload?.reviewContext || {};
  const evidence = workoutEvidence(workout);
  const analysisLaps = analysisLapsForWorkout(workout);
  const dataQuality = {
    hasHr: validHr(workout.avgHr) || analysisLaps.some((interval) => validHr(interval.avgHr)),
    hasDuration: numberOrZero(workout.durationMin) > 0,
    hasDistance: numberOrZero(workout.distanceKm) > 0 || analysisLaps.some((interval) => numberOrZero(interval.distanceMeters) > 0),
  };
  const trainingGoal = normalizedText(context.trainingGoal || workout.workoutType || null) || null;
  const reasons = [];
  const override = normalizeFamily(context.overrideAnalysisFamily);

  if (evidence.manualExclusion || override === "excluded") {
    return result({
      family: null,
      subtype: null,
      trainingGoal,
      eligible: false,
      reasons: ["manual_exclusion"],
      comparableKey: null,
      dataQuality,
    });
  }

  let family = inferredFamily(evidence, override);
  let subtype = inferredSubtype(workout, evidence);

  if (override && override !== family) {
    if (override === "z2" && (evidence.threshold || evidence.vo2 || evidence.hyrox || evidence.race || evidence.racePace)) {
      reasons.push("override_conflict");
      if (evidence.threshold) reasons.push("threshold_detected");
      if (evidence.vo2) reasons.push("vo2_detected");
      if (evidence.hyrox) reasons.push("hyrox_detected");
      if (evidence.race) reasons.push("race_detected");
    } else {
      family = override;
      if (override === "z2" && !subtype) subtype = inferredSubtype(workout, evidence);
    }
  }

  if (family === "vo2max") family = "vo2";

  if (family === "z2" && subtype === "run") {
    applyZ2RunEligibilityRules({ workout, evidence, dataQuality, reasons, analysisLaps });
    return result({
      family,
      subtype,
      trainingGoal,
      eligible: reasons.length === 0,
      reasons,
      comparableKey: reasons.length === 0 ? "z2_run" : null,
      dataQuality,
    });
  }

  if (evidence.threshold) reasons.push("threshold_detected");
  if (evidence.vo2) reasons.push("vo2_detected");
  return result({
    family,
    subtype,
    trainingGoal,
    eligible: false,
    reasons: reasons.length ? reasons : ["wrong_training_type"],
    comparableKey: null,
    dataQuality,
  });
}

export function hasZ2WorkoutTitle(workout, sport) {
  const title = normalizedText(workout?.title);
  const zone2 = /\b(?:z2|zone[\s_-]*2)\b/.test(title);
  if (sport === "running") return zone2 || /\b(?:easy[\s_-]+run|(?:easy[\s_-]+)?long[\s_-]*run)\b/.test(title);
  if (sport === "cycling") return zone2 || /\beasy[\s_-]+bike(?:erg)?\b/.test(title);
  return false;
}

export function isEligibleZ2Bike(workout) {
  if (workout?.sport === "running" || !hasZ2WorkoutTitle(workout, "cycling")) return false;
  const override = normalizeFamily(workout.rawPayload?.reviewContext?.overrideAnalysisFamily);
  const evidence = workoutEvidence(workout);
  return (!override || override === "z2")
    && !evidence.manualExclusion
    && !evidence.vo2 && !evidence.threshold && !evidence.hyrox
    && !evidence.race && !evidence.racePace && !evidence.intensiveStructure;
}

export function isEligibleZ2Run(workout) {
  const classification = classifyWorkout(workout);
  return classification.family === "z2" && classification.subtype === "run" && classification.eligible;
}

export function formatClassificationReason(reason) {
  return {
    wrong_sport: "Geen hardloopactiviteit.",
    wrong_training_type: "Geen volledige Z2-run.",
    threshold_detected: "Threshold-signaal gevonden.",
    vo2_detected: "VO2-signaal gevonden.",
    hyrox_detected: "HYROX-signaal gevonden.",
    race_detected: "Race/simulatie-signaal gevonden.",
    not_full_z2_session: "Niet duidelijk als volledige Z2-sessie gelabeld.",
    missing_z2_title: "Titel bevat geen Z2, Zone 2 of Easy run.",
    missing_hr: "Hartslag ontbreekt.",
    z2_hr_review: "Gemiddelde hartslag boven 150 bpm of minstens 10 minuten aan opeenvolgende laps boven 150 bpm. Bevestig de training in Datacheck.",
    missing_duration: "Duur ontbreekt.",
    manual_exclusion: "Handmatig uitgesloten.",
    override_conflict: "Handmatige override botst met duidelijke workout-inhoud.",
    bike_ski_row_detected: "Bike/Ski/Row-signaal gevonden.",
  }[reason] || reason;
}

function applyZ2RunEligibilityRules({ workout, evidence, dataQuality, reasons, analysisLaps }) {
  if (workout.sport !== "running") reasons.push("wrong_sport");
  if (evidence.threshold) reasons.push("threshold_detected");
  if (evidence.vo2) reasons.push("vo2_detected");
  if (evidence.hyrox) reasons.push("hyrox_detected");
  if (evidence.race || evidence.racePace) reasons.push("race_detected");
  if (evidence.ergOrBike) reasons.push("bike_ski_row_detected");
  if (evidence.intensiveStructure) reasons.push("wrong_training_type");
  if (!evidence.fullZ2Intent) reasons.push("not_full_z2_session");
  if (!hasZ2WorkoutTitle(workout, "running")) reasons.push("missing_z2_title");
  if (!dataQuality.hasDuration) reasons.push("missing_duration");
  if (!dataQuality.hasHr) reasons.push("missing_hr");
  if (workout.rawPayload?.reviewContext?.z2HrConfirmed !== true && needsZ2HeartRateReview(workout, analysisLaps)) {
    reasons.push("z2_hr_review");
  }
}

function needsZ2HeartRateReview(workout, laps) {
  if (validHr(workout.avgHr) > Z2_RUN_HR_MAX) return true;

  let highHeartRateSeconds = 0;
  for (const lap of laps) {
    const duration = numberOrZero(lap.durationSeconds);
    highHeartRateSeconds = duration > 0 && validHr(lap.avgHr) > Z2_RUN_HR_MAX
      ? highHeartRateSeconds + duration
      : 0;
    if (highHeartRateSeconds >= SUSTAINED_HIGH_HR_SECONDS) return true;
  }
  return false;
}

function inferredFamily(evidence, override) {
  if (override && override !== "z2") return override;
  if (evidence.compromised) return "hyrox";
  if (evidence.racePace) return "race_pace";
  if (evidence.race) return "race";
  if (evidence.hyrox) return "hyrox";
  if (evidence.vo2) return "vo2";
  if (evidence.threshold) return "threshold";
  if (evidence.strength) return "strength";
  if (evidence.fullZ2Intent || override === "z2") return "z2";
  return null;
}

function inferredSubtype(workout, evidence) {
  if (evidence.ski) return "ski";
  if (evidence.row) return "row";
  if (evidence.bike || workout.sport === "cycling") return "bike";
  if (workout.sport === "running") return "run";
  return null;
}

function workoutEvidence(workout) {
  const context = workout.rawPayload?.reviewContext || {};
  const title = normalizedText(workout.title);
  const type = normalizedText(workout.workoutType);
  const goal = normalizedText(context.trainingGoal);
  const category = normalizedText(context.bulkCategory);
  const structure = normalizedText(context.structureText);
  const notes = normalizedText(workout.notes);
  const haystack = `${title} ${type} ${goal} ${category} ${structure} ${notes}`;
  const intervals = analysisLapsForWorkout(workout);
  const hasOnlyLapZ2 = intervals.some((interval) => normalizedText(interval.effortGoal) === "z2");
  const hasWorkIntervals = intervals.some((interval) => {
    const role = normalizedText(interval.lapRole);
    return role === "work" || !["recovery", "rest", "transition", "warmup", "cooldown"].includes(role);
  });

  const threshold = /(threshold|treshold|drempel|\btempo\b|over under|over-under|over\/under|under over|under-over)/.test(haystack)
    || goal === "threshold"
    || category === "threshold"
    || type === "threshold"
    || thresholdRunLapPattern(workout);
  const vo2 = /(vo2|v02|vo2max|vo2 max|norwegian|norweigan|4x4|4\s*x\s*4|4x1k|4\s*x\s*1k|4x1km|4\s*x\s*1km)/.test(haystack)
    || goal === "vo2max"
    || category === "vo2max"
    || type === "vo2max"
    || vo2RunLapPattern(workout);
  const race = /(wedstrijd|race|rotterdam|utrecht|maastricht|berlijn|hyrox duo open)/.test(haystack)
    || goal === "race"
    || category.includes("race");
  const hyrox = /(hyrox|compromised|compromissed|station|sled|burpee|lunge|wall ?ball|farmer|sandbag)/.test(haystack)
    || workout.sport === "hyrox";
  const strength = /(kracht|strength|upper|lower|fullbody|full body|legday|rehab|gym)/.test(haystack)
    || workout.sport === "strength";
  const bike = /(bike|bikeerg|bike erg|fiets|ride)/.test(haystack)
    || intervals.some((interval) => normalizedText(interval.exerciseType) === "bike_erg");
  const ski = /(ski|skierg|ski erg)/.test(haystack)
    || intervals.some((interval) => normalizedText(interval.exerciseType) === "ski_erg");
  const row = /(row|rowerg|row erg)/.test(haystack)
    || intervals.some((interval) => normalizedText(interval.exerciseType) === "row_erg");
  const z2WorkoutIntent = goal === "z2"
    || category === "z2_general"
    || category === "bike_z2"
    || category === "erg_z2"
    || type === "z2"
    || /^z2($|[\s_-])/.test(type)
    || hasZ2WorkoutTitle(workout, workout.sport)
    || /(zone 2|zone2|\bz2\b|easy run|easy duur|duurloop|rustige duur|rustig hardlopen)/.test(haystack);
  const intensiveStructure = /(over under|over-under|over\/under|under over|under-over|interval|blok|rep|all out|race pace)/.test(haystack)
    && !/(easy run|rustige duur|duurloop)/.test(haystack);

  return {
    manualExclusion: Boolean(context.excludeFromAnalysis || context.reviewStatus === "excluded" || context.dataCheckStatus === "excluded"),
    threshold,
    vo2,
    racePace: isRacePaceWorkout(workout),
    compromised: isCompromisedWorkout(workout),
    race,
    hyrox,
    strength,
    bike,
    ski,
    row,
    ergOrBike: bike || ski || row,
    intensiveStructure,
    onlyLapZ2: hasOnlyLapZ2 && !z2WorkoutIntent,
    fullZ2Intent: Boolean(z2WorkoutIntent),
    hasWorkIntervals,
  };
}

function result(classification) {
  return {
    family: classification.family || null,
    subtype: classification.subtype || null,
    trainingGoal: classification.trainingGoal || null,
    eligible: Boolean(classification.eligible),
    reasons: [...new Set(classification.reasons || [])],
    comparableKey: classification.comparableKey || null,
    dataQuality: {
      hasHr: Boolean(classification.dataQuality?.hasHr),
      hasDuration: Boolean(classification.dataQuality?.hasDuration),
      hasDistance: Boolean(classification.dataQuality?.hasDistance),
    },
  };
}

function normalizeFamily(value) {
  const normalized = normalizedText(value);
  if (!normalized) return "";
  if (normalized === "vo2max") return "vo2";
  return FAMILY_VALUES.has(normalized) ? normalized : "";
}

function normalizedText(value) {
  return String(value || "").trim().toLowerCase();
}

function numberOrZero(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function thresholdRunLapPattern(workout) {
  if (workout?.sport !== "running") return false;
  const intervals = analysisLapsForWorkout(workout);
  if (!intervals.length) return false;
  const thresholdIntervals = intervals.filter((interval) => {
    const role = normalizedText(interval.lapRole || "work");
    if (["warmup", "cooldown", "recovery", "transition", "rest"].includes(role)) return false;
    const duration = numberOrZero(interval.durationSeconds);
    const distance = numberOrZero(interval.distanceMeters);
    const pace = duration && distance ? duration / (distance / 1000) : 0;
    return pace >= 250 && pace <= 285;
  });
  const thresholdSeconds = thresholdIntervals.reduce((sum, interval) => sum + numberOrZero(interval.durationSeconds), 0);
  const thresholdDistance = thresholdIntervals.reduce((sum, interval) => sum + numberOrZero(interval.distanceMeters), 0);
  return thresholdIntervals.length >= 2
    || thresholdSeconds >= 480
    || thresholdDistance >= 1800;
}

function vo2RunLapPattern(workout) {
  if (workout?.sport !== "running") return false;
  const intervals = analysisLapsForWorkout(workout);
  if (!intervals.length) return false;
  const vo2Intervals = intervals.filter((interval) => {
    const role = normalizedText(interval.lapRole || "work");
    if (["warmup", "cooldown", "recovery", "transition", "rest"].includes(role)) return false;
    const duration = numberOrZero(interval.durationSeconds);
    const distance = numberOrZero(interval.distanceMeters);
    const pace = duration && distance ? duration / (distance / 1000) : 0;
    return distance >= 300 && distance <= 850 && (!pace || pace <= 245);
  });
  return vo2Intervals.length >= 3;
}

function analysisLapsForWorkout(workout) {
  return getPreferredAnalysisLaps(workout).laps || [];
}

function validHr(value) {
  const hr = numberOrZero(value);
  return hr >= 35 && hr <= 230 ? hr : 0;
}

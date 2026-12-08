import { errorResponse, getCorsHeaders, jsonResponse } from "../_shared/cors.js";
import { createServiceClient, requireUser } from "../_shared/supabase_clients.js";

const INTERVALS_BASE_URL = "https://intervals.icu/api/v1";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: getCorsHeaders(req) });
  if (req.method !== "POST") return errorResponse("Method not allowed.", 405, req);

  try {
    const user = await requireUser(req);
    // The configured Intervals.icu key belongs to the single personal owner.
    const ownerCheck=await createServiceClient().from("garmin_personal_owner").select("owner_id").eq("owner_id",user.id).maybeSingle();
    if(ownerCheck.error||ownerCheck.data?.owner_id!==user.id||user.is_anonymous)return errorResponse("Niet bevoegd voor persoonlijke Intervals.icu-gegevens.",403,req);
    const body = await req.json().catch(() => ({}));
    const days = Math.min(Math.max(Number(body.days) || 30, 7), 730);
    const maxActivities = Math.min(Math.max(Number(body.limit) || 80, 1), 500);

    const apiKey = getSecret("INTERVALS_ICU_API_KEY");
    const athleteId = normalizeAthleteId(Deno.env.get("INTERVALS_ICU_ATHLETE_ID") || "0");
    const csvHeaders = {
      Authorization: `Basic ${btoa(`API_KEY:${apiKey}`)}`,
      Accept: "text/csv",
    };
    const jsonHeaders = {
      Authorization: `Basic ${btoa(`API_KEY:${apiKey}`)}`,
      Accept: "application/json",
    };

    const activities = await fetchIntervalsActivities(athleteId, csvHeaders, days);
    const summaries = activities.slice(0, maxActivities).map(summarizeIntervalsActivity);
    const supabase = createServiceClient();
    let wellness = { status: "unavailable", checked: 0, upserted: 0 };
    try {
      wellness = await syncIntervalsWellness(supabase, user.id, athleteId, csvHeaders);
    } catch (error) {
      wellness = { status: "error", checked: 0, upserted: 0 };
      console.error("Intervals.icu wellness sync failed:", error instanceof Error ? error.message : "unknown error");
    }
    const oldest = new Date();
    oldest.setDate(oldest.getDate() - days - 2);

    const { data: workouts, error: workoutError } = await supabase
      .from("workouts")
      .select("id,date,start_time,title,sport,workout_type,duration_min,distance_km,avg_hr,max_hr,load,raw_payload")
      .eq("user_id", user.id)
      .gte("date", oldest.toISOString().slice(0, 10))
      .order("date", { ascending: false });

    if (workoutError) throw workoutError;

    let matched = 0;
    let updated = 0;
    const previews = [];

    for (const summary of summaries) {
      const match = bestWorkoutMatch(summary, workouts || []);
      if (!match.workout || match.score < 45) {
        previews.push({ summary, matched: false, score: match.score, workoutId: "" });
        continue;
      }

      matched += 1;
      const existingPayload = match.workout.raw_payload || {};
      const detail = summary.id ? await fetchIntervalsActivityDetail(summary.id, jsonHeaders) : null;
      const lapDetail = extractIntervalsIcuLaps(detail);
      const intervalsIcu = {
        id: summary.id,
        syncedAt: new Date().toISOString(),
        score: match.score,
        title: summary.title,
        date: summary.date,
        sport: summary.sport,
        workoutType: summary.workoutType,
        durationMin: summary.durationMin,
        distanceKm: summary.distanceKm,
        avgHr: summary.avgHr,
        avgWatts: summary.avgWatts,
        load: summary.load,
        lapDetailStatus: lapDetail.status,
        lapSource: lapDetail.sourceArray,
        lapSourceKind: lapDetail.sourceKind,
        lapSourceArray: lapDetail.sourceArray,
        manualDetectionBasis: lapDetail.manualDetectionBasis,
        lapArrayOptions: lapDetail.arrayOptions,
        laps: lapDetail.laps,
        manualLaps: lapDetail.manualLaps,
        automaticLaps: lapDetail.automaticLaps,
        rawStructure: lapDetail.rawStructure,
        raw: summary.raw,
      };

      const { error: updateError } = await supabase
        .from("workouts")
        .update({
          load: summary.load || match.workout.load || 0,
          avg_hr: match.workout.avg_hr || summary.avgHr || null,
          raw_payload: {
            ...existingPayload,
            intervalsIcu,
          },
        })
        .eq("id", match.workout.id)
        .eq("user_id", user.id);

      if (updateError) throw updateError;
      updated += 1;
      previews.push({
        summary,
        matched: true,
        score: match.score,
        workoutId: match.workout.id,
        workoutTitle: match.workout.title,
      });
    }

    return jsonResponse({
      athleteId,
      checked: summaries.length,
      matched,
      updated,
      days,
      wellness,
      preview: previews.slice(0, 12),
    }, 200, req);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Intervals.icu sync mislukt.";
    return errorResponse(message, 400, req);
  }
});

function getSecret(name: string) {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing secret: ${name}`);
  return value;
}

function normalizeAthleteId(value: string) {
  const trimmed = String(value || "").trim();
  if (!trimmed || trimmed === "0") return "0";
  if (/^i\d+$/i.test(trimmed)) return trimmed.toLowerCase();
  if (/^\d+$/.test(trimmed)) return `i${trimmed}`;
  return trimmed;
}

function dateRangeQuery(days: number) {
  const newest = new Date();
  const oldest = new Date(newest);
  oldest.setDate(oldest.getDate() - days);
  return `?oldest=${oldest.toISOString().slice(0, 10)}&newest=${newest.toISOString().slice(0, 10)}`;
}

function amsterdamDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Amsterdam",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function shiftIsoDate(day: string, offset: number) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function normalizedWellnessField(value: string) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function wellnessValue(row: Record<string, string>, ...names: string[]) {
  const wanted = new Set(names.map(normalizedWellnessField));
  const entry = Object.entries(row).find(([key]) => wanted.has(normalizedWellnessField(key)));
  return entry ? entry[1] : null;
}

function wellnessNumber(value: unknown): number | null {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const parsed = Number(String(value).trim().replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

function wellnessDate(row: Record<string, string>) {
  const value = String(wellnessValue(row, "id", "date", "day") || "").trim();
  return value.match(/\d{4}-\d{2}-\d{2}/)?.[0] || "";
}

async function syncIntervalsWellness(supabase: any, userId: string, athleteId: string, headers: Record<string, string>) {
  const newest = amsterdamDate();
  const oldest = shiftIsoDate(newest, -364);
  const params = new URLSearchParams({
    oldest,
    newest,
    cols: "ctl,atl,rampRate,ctlLoad,atlLoad",
  });
  const response = await fetch(`${INTERVALS_BASE_URL}/athlete/${encodeURIComponent(athleteId)}/wellness.csv?${params}`, { headers });
  const text = await response.text();
  if (!response.ok) throw new Error(text || `Intervals.icu wellness API error ${response.status}`);

  const rows = parseCsv(text);
  const byDate = new Map<string, Record<string, unknown>>();
  for (const row of rows) {
    const date = wellnessDate(row);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const ctl = wellnessNumber(wellnessValue(row, "ctl", "fitness"));
    const atl = wellnessNumber(wellnessValue(row, "atl", "fatigue"));
    const form = wellnessNumber(wellnessValue(row, "form", "tsb")) ?? (ctl !== null && atl !== null ? ctl - atl : null);
    byDate.set(date, {
      user_id: userId,
      date,
      ctl,
      atl,
      form,
      ramp_rate: wellnessNumber(wellnessValue(row, "rampRate", "ramp_rate")),
      ctl_load: wellnessNumber(wellnessValue(row, "ctlLoad", "ctl_load")),
      atl_load: wellnessNumber(wellnessValue(row, "atlLoad", "atl_load")),
      fetched_at: new Date().toISOString(),
    });
  }

  const records = [...byDate.values()];
  if (!records.length) return { status: "empty", checked: rows.length, upserted: 0, oldest, newest };
  const { error } = await supabase
    .from("intervals_icu_fitness_daily")
    .upsert(records, { onConflict: "user_id,date" });
  if (error) throw error;
  return { status: "ok", checked: rows.length, upserted: records.length, oldest, newest };
}

async function fetchIntervalsActivities(athleteId: string, headers: Record<string, string>, days: number) {
  const response = await fetch(`${INTERVALS_BASE_URL}/athlete/${athleteId}/activities.csv${dateRangeQuery(days)}`, { headers });
  const text = await response.text();
  if (!response.ok) throw new Error(text || `Intervals.icu API error ${response.status}`);
  return parseCsv(text);
}

async function fetchIntervalsActivityDetail(activityId: string, headers: Record<string, string>) {
  const response = await fetch(`${INTERVALS_BASE_URL}/activity/${activityId}?intervals=true`, { headers });
  const text = await response.text();
  if (!response.ok) return { error: text || `Intervals.icu activity detail error ${response.status}` };
  try {
    return JSON.parse(text);
  } catch {
    return { error: "Intervals.icu detail response was not JSON." };
  }
}

function parseCsv(text: string) {
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) return [];
  const headers = splitCsvLine(lines[0]).map((header) => header.trim());
  return lines.slice(1).map((line) => {
    const values = splitCsvLine(line);
    return Object.fromEntries(headers.map((header, index) => [header, values[index] || ""]));
  });
}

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

function extractIntervalsIcuLaps(detail: any) {
  if (!detail || typeof detail !== "object" || detail.error) {
    return emptyLapDetail(detail?.error || "Geen detaildata opgehaald.");
  }

  const rawStructure = intervalsRawStructure(detail);
  const candidates = [
    "manual_laps",
    "device_laps",
    "garmin_laps",
    "activity_laps",
    "recording_laps",
    "laps",
    "lap_data",
    "intervals",
    "icu_intervals",
    "work_intervals",
    "splits",
    "auto_splits",
  ].map((name) => ({
    name,
    rows: Array.isArray(detail[name]) ? detail[name] : [],
    kind: intervalsIcuSourceKind(name),
  })).filter((candidate) => candidate.rows.length)
    .map((candidate) => ({
      ...candidate,
      manualEvidence: manualEvidenceForRows(candidate.rows, candidate.name),
      sampleKeys: sampleKeys(candidate.rows[0]),
    }));

  if (!candidates.length) return emptyLapDetail("Geen lap-arrays in Intervals.icu detailresponse.", rawStructure);

  const manualCandidate = candidates.find((candidate) => candidate.kind === "intervals_icu_manual" && candidate.manualEvidence);
  const selected = manualCandidate || candidates[0];
  const mapped = selected.rows
    .map((row: any, index: number) => mapIntervalsIcuLap(row, index, selected.name, selected.kind, selected.manualEvidence))
    .filter((lap: any) => lap.durationSeconds || lap.distanceMeters || lap.name);

  const manualLaps = selected.kind === "intervals_icu_manual" && selected.manualEvidence ? mapped : [];
  const automaticLaps = selected.kind === "automatic" ? mapped : [];

  return {
    status: mapped.length ? "ok" : "empty",
    sourceArray: selected.name,
    sourceKind: selected.kind,
    manualDetectionBasis: selected.manualEvidence || "manual status niet betrouwbaar vast te stellen",
    arrayOptions: candidates.map((candidate) => ({
      name: candidate.name,
      count: candidate.rows.length,
      kind: candidate.kind,
      manualEvidence: candidate.manualEvidence || "",
      sampleKeys: candidate.sampleKeys,
    })),
    laps: mapped,
    manualLaps,
    automaticLaps,
    rawStructure,
  };
}

function emptyLapDetail(reason: string, rawStructure: Record<string, any> | null = null) {
  return {
    status: "missing",
    sourceArray: "",
    sourceKind: "",
    manualDetectionBasis: reason,
    arrayOptions: [],
    laps: [],
    manualLaps: [],
    automaticLaps: [],
    rawStructure,
  };
}

function intervalsIcuSourceKind(arrayName: string) {
  const normalized = String(arrayName || "").toLowerCase();
  if (INTERVALS_MANUAL_ARRAY_NAMES.has(normalized)) return "intervals_icu_manual";
  if (INTERVALS_AUTOMATIC_ARRAY_NAMES.has(normalized)) return "automatic";
  return "";
}

function manualEvidenceForRows(rows: Record<string, any>[], sourceArray: string) {
  const explicit = rows.find((row) => explicitManualEvidence(row));
  if (explicit) return `explicit_field:${explicitManualEvidence(explicit)}`;
  if (INTERVALS_MANUAL_ARRAY_NAMES.has(String(sourceArray || "").toLowerCase())) return `source_array:${sourceArray}:unverified`;
  return "";
}

function explicitManualEvidence(row: Record<string, any> = {}) {
  const fields = [
    "manual",
    "is_manual",
    "manualLap",
    "manual_lap",
    "athlete_marked",
    "pressed",
    "pressed_lap",
    "device_lap",
    "recording_lap",
  ];
  return fields.find((field) => truthyManualValue(row[field])) || "";
}

function truthyManualValue(value: any) {
  return value === true || value === 1 || value === "1" || String(value || "").toLowerCase() === "true";
}

function intervalsRawStructure(detail: Record<string, any>) {
  const topLevelKeys = Object.keys(detail || {}).slice(0, 80);
  const arrayFields = topLevelKeys
    .filter((key) => Array.isArray(detail[key]))
    .map((key) => ({
      name: key,
      count: detail[key].length,
      sampleKeys: sampleKeys(detail[key][0]),
    }));
  return { topLevelKeys, arrayFields };
}

function sampleKeys(row: Record<string, any> = {}) {
  if (!row || typeof row !== "object") return [];
  return Object.keys(row).slice(0, 30);
}

function sourceMetadataForRow(row: Record<string, any>, sourceArray: string, sourceKind: string, manualEvidence: string) {
  const sourceKeys = sampleKeys(row);
  return {
    provider: "intervals_icu",
    sourceArray,
    sourceKind,
    manualEvidence,
    originalKeys: sourceKeys,
    originalType: firstAny(row, ["type", "Type", "kind", "category", "Category", "zone", "Zone"]) || "",
    originalRole: firstAny(row, ["role", "Role", "lap_role", "interval_type", "intervalType"]) || "",
    originalName: firstAny(row, ["name", "Name", "label", "Label"]) || "",
  };
}

function mapIntervalsIcuLap(row: Record<string, any>, index: number, sourceArray: string, sourceKind: string, manualEvidence: string) {
  const durationSeconds = durationSecondsFromAny(row, [
    "moving_time",
    "elapsed_time",
    "duration",
    "secs",
    "seconds",
    "Time",
  ]);
  const distanceMeters = numberFromAny(row, ["distance", "Distance", "total_distance"]); // JSON activity-detail distance is in meters, including short intervals.
  const avgHr = Math.round(numberFromAny(row, ["average_heartrate", "avg_hr", "Average HR", "Avg HR", "hr"]));
  const maxHr = Math.round(numberFromAny(row, ["max_heartrate", "max_hr", "Max HR"]));
  const avgWatts = Math.round(numberFromAny(row, ["weighted_average_watts", "avg_watts", "Average Watts", "power", "watts"]));
  const startOffsetSeconds = durationSecondsFromAny(row, ["start_offset_seconds", "start", "offset", "start_sec"]);
  const lapId = firstAny(row, ["id", "Id", "lap_id", "interval_id"]) || `${sourceArray}-${index + 1}`;
  const role = String(firstAny(row, ["lapRole", "lap_role", "role", "Role", "type", "Type", "interval_type", "intervalType"]) || "").toLowerCase();
  const sourceMetadata = sourceMetadataForRow(row, sourceArray, sourceKind, manualEvidence);
  const analysisLapSource = sourceKind === "intervals_icu_manual" && manualEvidence
    ? "intervals_icu_manual"
    : sourceKind || "intervals_icu";

  return {
    intervalIndex: index + 1,
    name: firstAny(row, ["name", "Name", "label", "Label"]) || `Lap ${index + 1}`,
    exerciseType: "",
    lapRole: role,
    effortGoal: "",
    startOffsetSeconds,
    durationSeconds,
    distanceMeters,
    avgHr: validHr(avgHr),
    maxHr: validHr(maxHr),
    avgPace: paceFromSecondsAndMeters(durationSeconds, distanceMeters),
    sourceMetadata,
    rawPayload: {
      analysisLapSource,
      source: "intervals_icu",
      lapSource: analysisLapSource,
      intervalsIcuSourceArray: sourceArray,
      intervalsIcuLapId: lapId,
      manual: analysisLapSource === "intervals_icu_manual",
      manualDetection: manualEvidence,
      avg_watts: avgWatts || undefined,
      sourceMetadata,
    },
  };
}

function splitCsvLine(line: string) {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];
    if (char === "\"" && quoted && next === "\"") {
      cell += "\"";
      index += 1;
    } else if (char === "\"") {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      cells.push(cell);
      cell = "";
    } else {
      cell += char;
    }
  }
  cells.push(cell);
  return cells;
}

function summarizeIntervalsActivity(activity: Record<string, string>) {
  const title = firstValue(activity, ["Name", "name", "Filename", "file_name"]) || "Intervals.icu activiteit";
  const date = normalizeDate(firstValue(activity, ["Date", "date", "start_date", "start_date_local"]));
  const sport = mapSport(firstValue(activity, ["Type", "type", "Sport", "sport", "Category", "category"]));
  const durationSeconds = durationSecondsFromActivity(activity, ["Duration", "duration", "Moving Time", "moving_time", "elapsed_time"]);
  const distanceMeters = distanceMetersFromActivity(activity, ["Distance", "distance", "total_distance"]);

  return {
    id: firstValue(activity, ["Id", "id", "icu_activity_id"]),
    title,
    date,
    sport,
    workoutType: inferWorkoutType(title, sport),
    durationMin: durationSeconds ? Math.round(durationSeconds / 60) : 0,
    distanceKm: distanceMeters ? Number((distanceMeters / 1000).toFixed(2)) : 0,
    avgHr: Math.round(numberFromActivity(activity, ["Avg HR", "average_heartrate", "avg_hr", "average_hr"])),
    avgWatts: Math.round(numberFromActivity(activity, ["Average Watts", "weighted_average_watts", "avg_watts", "power"])),
    load: Math.round(numberFromActivity(activity, ["Training Load", "training_load", "load", "icu_training_load"])),
    raw: activity,
  };
}

function bestWorkoutMatch(summary: ReturnType<typeof summarizeIntervalsActivity>, workouts: Record<string, any>[]) {
  let best = { workout: null as Record<string, any> | null, score: 0 };
  for (const workout of workouts) {
    let score = 0;
    if (workout.date === summary.date) score += 35;
    else if (Math.abs(daysBetween(workout.date, summary.date)) <= 1) score += 15;
    if (normalizedTitle(workout.title) && normalizedTitle(workout.title) === normalizedTitle(summary.title)) score += 30;
    if (durationClose(Number(workout.duration_min || 0), summary.durationMin)) score += 18;
    if (distanceClose(Number(workout.distance_km || 0), summary.distanceKm)) score += 14;
    if (sportCompatible(workout.sport, summary.sport)) score += 8;
    if (score > best.score) best = { workout, score };
  }
  return best;
}

function firstValue(activity: Record<string, string>, keys: string[]) {
  for (const key of keys) {
    const value = activity[key];
    if (value !== undefined && value !== null && String(value).trim() !== "") return String(value).trim();
  }
  return "";
}

function numberFromActivity(activity: Record<string, string>, keys: string[]) {
  const raw = firstValue(activity, keys).replace(",", ".");
  const value = Number(raw);
  return Number.isFinite(value) ? value : 0;
}

function firstAny(object: Record<string, any>, keys: string[]) {
  for (const key of keys) {
    const value = object?.[key];
    if (value !== undefined && value !== null && String(value).trim() !== "") return String(value).trim();
  }
  return "";
}

function numberFromAny(object: Record<string, any>, keys: string[]) {
  const raw = firstAny(object, keys).replace(",", ".");
  const value = Number(raw);
  return Number.isFinite(value) ? value : 0;
}

function durationSecondsFromActivity(activity: Record<string, string>, keys: string[]) {
  const raw = firstValue(activity, keys);
  if (!raw) return 0;
  const text = raw.trim();
  if (/^\d+:\d{2}(:\d{2})?$/.test(text)) {
    const parts = text.split(":").map((part) => Number(part));
    if (parts.length === 2) return (parts[0] * 60) + parts[1];
    return (parts[0] * 3600) + (parts[1] * 60) + parts[2];
  }
  return numberFromActivity(activity, keys);
}

function durationSecondsFromAny(object: Record<string, any>, keys: string[]) {
  const raw = firstAny(object, keys);
  if (!raw) return 0;
  const text = raw.trim();
  if (/^\d+:\d{2}(:\d{2})?$/.test(text)) {
    const parts = text.split(":").map((part) => Number(part));
    if (parts.length === 2) return (parts[0] * 60) + parts[1];
    return (parts[0] * 3600) + (parts[1] * 60) + parts[2];
  }
  return numberFromAny(object, keys);
}

function distanceMetersFromActivity(activity: Record<string, string>, keys: string[]) {
  const value = numberFromActivity(activity, keys);
  if (!value) return 0;
  return value < 500 ? value * 1000 : value;
}

function distanceMetersFromAny(object: Record<string, any>, keys: string[]) {
  const value = numberFromAny(object, keys);
  if (!value) return 0;
  return value < 500 ? value * 1000 : value;
}

function validHr(value: number) {
  const hr = Math.round(Number(value) || 0);
  return hr >= 35 && hr <= 230 ? hr : 0;
}

function paceFromSecondsAndMeters(seconds: number, meters: number) {
  const distanceKm = Number(meters || 0) / 1000;
  if (!distanceKm) return "";
  const secondsPerKm = Math.round(Number(seconds || 0) / distanceKm);
  if (!secondsPerKm || !Number.isFinite(secondsPerKm)) return "";
  return `${Math.floor(secondsPerKm / 60)}:${String(secondsPerKm % 60).padStart(2, "0")}/km`;
}

function normalizeDate(value: string) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isNaN(date.getTime())) return date.toISOString().slice(0, 10);
  const match = value.match(/\d{4}-\d{2}-\d{2}/);
  return match?.[0] || value.slice(0, 10);
}

function mapSport(value: string) {
  const text = value.toLowerCase();
  if (/run|hardlopen|treadmill/.test(text)) return "running";
  if (/ride|bike|cycling|fiets/.test(text)) return "cycling";
  if (/strength|weight|kracht|workout|fitness/.test(text)) return "strength";
  if (/row/.test(text)) return "rowing";
  if (/ski/.test(text)) return "ski_erg";
  return text || "other";
}

function inferWorkoutType(title: string, sport: string) {
  const text = `${title} ${sport}`.toLowerCase();
  if (/vo2|v02|4x4|4\s*x\s*4|norwegian|norweigan|4x1/.test(text)) return "vo2max";
  if (/threshold|treshold|drempel|tempo/.test(text)) return "threshold";
  if (/z2|zone 2|easy|recovery|herstel/.test(text)) return "z2";
  if (/hyrox|compromised|stations|race|wedstrijd/.test(text)) return "hyrox";
  if (/strength|kracht|upper|lower|fullbody|leg/.test(text)) return "strength";
  return sport === "running" ? "run" : sport;
}

function normalizedTitle(value: string) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function durationClose(a: number, b: number) {
  if (!a || !b) return false;
  return Math.abs(a - b) / Math.max(a, b) <= 0.15;
}

function distanceClose(a: number, b: number) {
  if (!a || !b) return false;
  return Math.abs(a - b) / Math.max(a, b) <= 0.15;
}

function sportCompatible(a: string, b: string) {
  if (!a || !b) return false;
  if (a === b) return true;
  if (["cycling", "bike_erg"].includes(a) && ["cycling", "bike_erg"].includes(b)) return true;
  if (["strength", "other"].includes(a) && ["strength", "other"].includes(b)) return true;
  return false;
}

function daysBetween(a: string, b: string) {
  const left = new Date(a).getTime();
  const right = new Date(b).getTime();
  if (!left || !right) return 999;
  return Math.round((left - right) / 86400000);
}

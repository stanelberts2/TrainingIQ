const ERG_TYPES = ["ski_erg", "row_erg"];
const EXCLUDED_ROLES = new Set(["rest", "recovery", "transition", "warmup", "warm_up", "cooldown", "cool_down"]);
const RECORDED_DISTANCE_SOURCES = new Set(["erg_console", "erg_sensor", "concept2_logbook"]);

function positive(value) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function measuredDistance(item) {
  const raw = item.rawPayload || {};
  if (raw.metricUnavailable || raw.estimatedDistanceFromWatts || raw.estimatedDistanceFromPace500
      || raw.standardBikeLapDistanceMeters) return null;
  // A lap label says what was done; it does not prove that GPS/derived metres
  // were measured by that machine. Only accept explicitly attributed metres.
  if (!RECORDED_DISTANCE_SOURCES.has(raw.distanceSource)) return null;
  return positive(raw.recordedDistanceMeters);
}

function add(s, item) {
  const duration = positive(item.durationSeconds);
  const distance = measuredDistance(item);
  s.blocks += 1;
  if (duration !== null) {
    s.timedBlocks += 1;
    s.durationSeconds = (s.durationSeconds ?? 0) + duration;
  }
  if (distance !== null) {
    s.distanceBlocks += 1;
    s.distanceMeters = (s.distanceMeters ?? 0) + distance;
  }
  if (duration !== null && distance !== null) {
    s.paceBlocks += 1;
    s.pairedSeconds += duration;
    s.pairedMeters += distance;
  }
}

/** Show measured evidence for explicitly recorded erg blocks, not sessions.
 * Choose one representation per machine so duplicate station/lap data isn't
 * added together. Explicit station records take priority; otherwise use laps.
 */
export function summarizeMeasuredErg({ segments = [], laps = [] } = {}) {
  const stations = Array.isArray(segments) ? segments : [];
  const intervals = Array.isArray(laps) ? laps : [];

  return ERG_TYPES.flatMap(type => {
    const byStation = stations.filter(item => item?.segmentType === type);
    const isEligibleLap = item => item?.exerciseType === type && !EXCLUDED_ROLES.has(item.lapRole);
    const selected = byStation.length ? byStation : intervals.filter(isEligibleLap);
    if (!selected.length) return [];

    const summary = {
      type,
      representation: byStation.length ? "segments" : "laps",
      blocks: 0,
      timedBlocks: 0,
      distanceBlocks: 0,
      paceBlocks: 0,
      durationSeconds: null,
      distanceMeters: null,
      pairedSeconds: 0,
      pairedMeters: 0,
    };
    selected.forEach(item => add(summary, item));
    const { pairedSeconds, pairedMeters, ...result } = summary;
    return [{ ...result, pace500Seconds: pairedMeters ? 500 * pairedSeconds / pairedMeters : null }];
  });
}

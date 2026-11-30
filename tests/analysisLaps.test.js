import assert from "node:assert/strict";
import {
  ANALYSIS_LAP_SOURCES,
  getPreferredAnalysisLaps,
} from "../data/analysisLaps.js";

function lap(overrides = {}) {
  return {
    intervalIndex: 1,
    name: "Lap 1",
    lapRole: "work",
    durationSeconds: 300,
    distanceMeters: 1000,
    avgHr: 145,
    rawPayload: {},
    ...overrides,
    rawPayload: {
      ...((overrides || {}).rawPayload || {}),
    },
  };
}

{
  const workout = {
    intervals: [
      lap({ rawPayload: { analysisLapSource: "strava", stravaLapId: "s1" } }),
    ],
    rawPayload: {
      intervalsIcu: {
        lapSourceArray: "device_laps",
        lapArrayOptions: [
          { name: "device_laps", count: 1, kind: "intervals_icu_manual", manualEvidence: "source_array:device_laps:unverified", sampleKeys: ["id", "duration", "distance"] },
          { name: "intervals", count: 2, kind: "automatic", manualEvidence: "", sampleKeys: ["id", "duration"] },
        ],
        rawStructure: {
          topLevelKeys: ["id", "device_laps", "intervals"],
          arrayFields: [
            { name: "device_laps", count: 1, sampleKeys: ["id", "duration", "distance"] },
            { name: "intervals", count: 2, sampleKeys: ["id", "duration"] },
          ],
        },
        manualLaps: [
          lap({
            name: "Pressed lap",
            sourceMetadata: { provider: "intervals_icu", sourceArray: "device_laps", originalKeys: ["id", "duration", "distance"] },
            rawPayload: {
              analysisLapSource: "intervals_icu_manual",
              intervalsIcuLapId: "i1",
              intervalsIcuSourceArray: "device_laps",
              manualDetection: "source_array:device_laps:unverified",
              sourceMetadata: { provider: "intervals_icu", sourceArray: "device_laps", originalKeys: ["id", "duration", "distance"] },
            },
          }),
        ],
      },
    },
  };
  const result = getPreferredAnalysisLaps(workout);
  assert.equal(result.source, ANALYSIS_LAP_SOURCES.INTERVALS_ICU_MANUAL);
  assert.equal(result.laps.length, 1);
  assert.equal(result.laps[0].name, "Pressed lap");
  assert.equal(result.metadata.stravaLapCount, 1);
  assert.equal(result.metadata.selectedSourceArray, "device_laps");
  assert.equal(result.metadata.manualCertainty, "source_array_unverified");
  assert.deepEqual(result.laps[0].sourceMetadata.originalKeys, ["id", "duration", "distance"]);
}

{
  const workout = {
    intervals: [
      lap({ name: "Strava lap", rawPayload: { analysisLapSource: "strava", stravaLapId: "s1" } }),
    ],
    rawPayload: {},
  };
  const result = getPreferredAnalysisLaps(workout);
  assert.equal(result.source, ANALYSIS_LAP_SOURCES.STRAVA);
  assert.equal(result.laps.length, 1);
  assert.equal(result.laps[0].name, "Strava lap");
}

{
  const workout = {
    intervals: [
      lap({
        name: "Strava lap with native HR",
        avgHr: null,
        maxHr: null,
        average_heartrate: 166,
        max_heartrate: 181,
        rawPayload: { analysisLapSource: "strava", stravaLapId: "s-hr" },
      }),
      lap({
        name: "Intervals lap with camel HR",
        avgHr: null,
        averageHeartRate: 164,
        rawPayload: {
          analysisLapSource: "intervals_icu_manual",
          intervalsIcuLapId: "i-hr",
          manualDetection: "explicit",
        },
      }),
    ],
    rawPayload: {},
  };
  const result = getPreferredAnalysisLaps(workout);
  assert.equal(result.source, ANALYSIS_LAP_SOURCES.INTERVALS_ICU_MANUAL);
  assert.equal(result.laps[0].avgHr, 164);
}

{
  const workout = {
    intervals: [
      lap({
        name: "Strava lap with native HR",
        avgHr: null,
        maxHr: null,
        average_heartrate: 166,
        max_heartrate: 181,
        rawPayload: { analysisLapSource: "strava", stravaLapId: "s-hr" },
      }),
    ],
    rawPayload: {},
  };
  const result = getPreferredAnalysisLaps(workout);
  assert.equal(result.source, ANALYSIS_LAP_SOURCES.STRAVA);
  assert.equal(result.laps[0].avgHr, 166);
  assert.equal(result.laps[0].maxHr, 181);
}

{
  const workout = {
    intervals: [
      lap({ name: "Auto split", rawPayload: { analysisLapSource: "automatic" } }),
    ],
    rawPayload: {},
  };
  const result = getPreferredAnalysisLaps(workout);
  assert.equal(result.source, ANALYSIS_LAP_SOURCES.AUTOMATIC);
  assert.equal(result.laps.length, 1);
}

{
  const workout = {
    intervals: [
      lap({ name: "Strava lap", rawPayload: { analysisLapSource: "strava", stravaLapId: "s1" } }),
    ],
    rawPayload: {
      intervalsIcu: {
        automaticLaps: [
          lap({ name: "5-min stream split", rawPayload: { analysisLapSource: "automatic", intervalsIcuSourceArray: "intervals" } }),
        ],
        laps: [
          lap({ name: "ICU auto interval", rawPayload: { source: "intervals_icu", intervalsIcuSourceArray: "intervals" } }),
        ],
      },
    },
  };
  const result = getPreferredAnalysisLaps(workout);
  assert.equal(result.source, ANALYSIS_LAP_SOURCES.STRAVA);
  assert.equal(result.metadata.intervalsIcuManualCount, 0);
  assert.equal(result.metadata.automaticLapCount, 1);
}

{
  const workout = {
    intervals: [
      lap({ name: "Strava lap", rawPayload: { analysisLapSource: "strava", stravaLapId: "s1" } }),
    ],
    rawPayload: {
      intervalsIcu: {
        manualLaps: [
          lap({ name: "Manual lap A", rawPayload: { analysisLapSource: "intervals_icu_manual", intervalsIcuLapId: "i1" } }),
        ],
        laps: [
          lap({ name: "Manual lap A duplicate", rawPayload: { analysisLapSource: "intervals_icu_manual", intervalsIcuLapId: "i1" } }),
        ],
      },
    },
  };
  const result = getPreferredAnalysisLaps(workout);
  assert.equal(result.source, ANALYSIS_LAP_SOURCES.INTERVALS_ICU_MANUAL);
  assert.equal(result.laps.length, 1);
  assert.equal(result.laps[0].name, "Manual lap A");
}

{
  const workout = {
    intervals: [
      lap({ name: "Strava lap", rawPayload: { analysisLapSource: "strava", stravaLapId: "s1" } }),
    ],
    rawPayload: {
      intervalsIcu: {
        manualLaps: [
          lap({ name: "Explicit device lap", rawPayload: { source: "intervals_icu", intervalsIcuSourceKind: "intervals_icu_manual", manualDetection: "explicit_field:device_lap", device_lap: true } }),
        ],
      },
    },
  };
  const result = getPreferredAnalysisLaps(workout);
  assert.equal(result.source, ANALYSIS_LAP_SOURCES.INTERVALS_ICU_MANUAL);
  assert.equal(result.metadata.manualCertainty, "explicit");
}

{
  const workout = {
    intervals: [],
    rawPayload: {
      intervalsIcu: {
        manualLaps: [
          lap({ name: "Warming-up", lapRole: "warmup", rawPayload: { analysisLapSource: "intervals_icu_manual", intervalsIcuLapId: "w" } }),
          lap({ name: "Werkblok", lapRole: "work", rawPayload: { analysisLapSource: "intervals_icu_manual", intervalsIcuLapId: "work" } }),
          lap({ name: "Herstel", lapRole: "recovery", rawPayload: { analysisLapSource: "intervals_icu_manual", intervalsIcuLapId: "r" } }),
          lap({ name: "Cooling-down", lapRole: "cooldown", rawPayload: { analysisLapSource: "intervals_icu_manual", intervalsIcuLapId: "c" } }),
        ],
      },
    },
  };
  const result = getPreferredAnalysisLaps(workout);
  assert.deepEqual(result.laps.map((item) => item.lapRole), ["warmup", "work", "recovery", "cooldown"]);
}

{
  const workout = {
    intervals: [],
    rawPayload: {
      intervalsIcu: {
        laps: [
          lap({ name: "Unknown Intervals row", rawPayload: { source: "intervals_icu", intervalsIcuSourceArray: "intervals" } }),
        ],
      },
    },
  };
  const result = getPreferredAnalysisLaps(workout);
  assert.equal(result.source, ANALYSIS_LAP_SOURCES.NONE);
  assert.equal(result.metadata.intervalsIcuCount, 1);
  assert.equal(result.metadata.intervalsIcuManualCount, 0);
  assert.match(result.reason, /manual status/i);
}

{
  const workout = {
    intervals: [],
    rawPayload: {
      intervalsIcu: {
        laps: [
          lap({ name: "Manual-looking array without evidence", rawPayload: { source: "intervals_icu", intervalsIcuSourceArray: "manual_laps" } }),
        ],
      },
    },
  };
  const result = getPreferredAnalysisLaps(workout);
  assert.equal(result.source, ANALYSIS_LAP_SOURCES.NONE);
  assert.equal(result.metadata.manualCertainty, "none");
}

console.log("analysisLaps tests passed");

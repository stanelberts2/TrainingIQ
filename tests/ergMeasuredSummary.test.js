import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeMeasuredErg } from "../data/ergMeasuredSummary.js";

test("whole HYROX activity, title and descriptions never manufacture erg blocks", () => {
  assert.deepEqual(summarizeMeasuredErg({
    title: "HYROX 1000 m SkiErg + RowErg",
    durationSeconds: 3600, distanceMeters: 9000,
    laps: [{ exerciseType: "run", durationSeconds: 900 }],
  }), []);
});

test("uses explicitly labelled blocks; separates machines and does not count recovery", () => {
  const result = summarizeMeasuredErg({
    laps: [
      { exerciseType: "ski_erg", lapRole: "work", durationSeconds: 122, distanceMeters: 500 },
      { exerciseType: "ski_erg", lapRole: "recovery", durationSeconds: 30 },
      { exerciseType: "row_erg", lapRole: "work", durationSeconds: 240, rawPayload: { distanceSource: "erg_console", recordedDistanceMeters: 1000 } },
    ],
  });
  assert.equal(result.length, 2);
  assert.deepEqual(result[0], {
    type: "ski_erg", representation: "laps", blocks: 1, timedBlocks: 1,
    distanceBlocks: 0, paceBlocks: 0, durationSeconds: 122, distanceMeters: null, pace500Seconds: null,
  });
  assert.equal(result[1].distanceMeters, 1000);
  assert.equal(result[1].pace500Seconds, 120);
});

test("pace totals only complete pairs; an unpaired duration or distance cannot affect pace", () => {
  const raw = metres => ({ distanceSource: "concept2_logbook", recordedDistanceMeters: metres });
  const [summary] = summarizeMeasuredErg({
    segments: [
      { segmentType: "ski_erg", durationSeconds: 100, rawPayload: raw(500) },
      { segmentType: "ski_erg", durationSeconds: 260, rawPayload: raw(1000) },
      { segmentType: "ski_erg", durationSeconds: 60 },
      { segmentType: "ski_erg", rawPayload: raw(750) },
    ],
    laps: [{ exerciseType: "ski_erg", durationSeconds: 100, rawPayload: raw(500) }],
  });
  assert.equal(summary.representation, "segments");
  assert.equal(summary.blocks, 4);
  assert.equal(summary.durationSeconds, 420);
  assert.equal(summary.distanceMeters, 2250);
  assert.equal(summary.paceBlocks, 2);
  assert.equal(summary.pace500Seconds, 120);
});

test("unknown, estimated or untyped distances never produce a measured pace", () => {
  const [summary] = summarizeMeasuredErg({
    laps: [
      { exerciseType: "row_erg", durationSeconds: true, distanceMeters: 499, rawPayload: { manualPace500: "2:03" } },
      { exerciseType: "row_erg", durationSeconds: Infinity, rawPayload: { recordedDistanceMeters: 500, distanceSource: "garmin_gps" } },
      { exerciseType: "row_erg", durationSeconds: -2, rawPayload: { recordedDistanceMeters: 500, distanceSource: "erg_sensor", estimatedDistanceFromWatts: true } },
    ],
  });
  assert.equal(summary.durationSeconds, null);
  assert.equal(summary.distanceMeters, null);
  assert.equal(summary.pace500Seconds, null);
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { mapStravaActivityToWorkoutRows } from "../supabase/functions/_shared/strava_mapper.js";

const source = await readFile(new URL("../supabase/functions/strava-sync-now/index.ts", import.meta.url), "utf8");

function setup({ upstreamError } = {}) {
  const writes = [];
  const client = {
    from(table) {
      return {
        select() {
          return {
            eq() { return this; },
            async single() { return { data: { id: "connection" } }; },
            then(resolve) {
              resolve({ data: [{ lap_index: 1, effort_goal: "z2", lap_role: "work", exercise_type: "run" }] });
            },
          };
        },
        update(row) {
          writes.push({ table, row });
          return { async eq() { return { error: null }; } };
        },
        delete() { return { async eq() { return { error: null }; } }; },
        async upsert(row) { writes.push({ table, row }); return { error: null }; },
        async insert(row) { writes.push({ table, row }); return { error: null }; },
      };
    },
  };
  let handler;
  // Supply external dependencies while exercising the deployed request handler.
  runInNewContext(source.replace(/^import\s+[\s\S]*?;\n/gm, ""), {
    Deno: { serve(fn) { handler = fn; } },
    Response,
    Error,
    createServiceClient: () => client,
    requireUser: async () => ({ id: "test-user" }),
    getValidStravaToken: async () => "test-token",
    fetchStravaActivities: async () => {
      if (upstreamError) throw new Error(upstreamError);
      return [{ id: 42 }];
    },
    fetchStravaActivity: async () => ({
      id: 42, name: "Fixture run", sport_type: "Run", start_date_local: "2026-01-01T12:00:00Z",
      moving_time: 1800, distance: 5000,
    }),
    fetchStravaActivityLaps: async () => [{ id: 10, lap_index: 1, distance: 1000, moving_time: 360 }],
    fetchStravaActivityStreams: async () => ({}),
    mapStravaActivityToWorkoutRows,
    jsonResponse: (body, status) => Response.json(body, { status }),
    errorResponse: (message, status) => Response.json({ message }, { status }),
  });
  return {
    writes,
    sync: () => handler(new Request("https://example.test/strava-sync-now", {
      method: "POST", body: JSON.stringify({ mode: "recent", limit: 1 }),
    })),
  };
}

test("Strava recent sync imports a workout and returns HTTP 200", async () => {
  const { sync, writes } = setup();
  const response = await sync();
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.imported, 1);
  assert.equal(result.laps, 1);
  const lap = writes.find(({ table }) => table === "workout_laps")?.row[0];
  assert.equal(lap.effort_goal, "z2");
  assert.equal(lap.raw_payload.analysisLapSource, "strava");
  assert.ok(writes.some(({ table }) => table === "workouts"));
  assert.ok(writes.some(({ row }) => row.sync_status === "connected"));
});

test("Strava upstream error still surfaces as HTTP 400 with its reason", async () => {
  const { sync, writes } = setup({ upstreamError: "Strava rejected the request" });
  const response = await sync();
  assert.equal(response.status, 400);
  assert.equal((await response.json()).message, "Strava rejected the request");
  assert.ok(writes.every(({ table }) => table !== "workouts"));
});

test("explicit HYROX title specializes only generic Strava Workout sport", () => {
  const activity = {
    id: 42, name: "HYROX fixture", sport_type: "Workout",
    start_date_local: "2026-01-01T12:00:00Z", moving_time: 3200,
  };
  const map = value => mapStravaActivityToWorkoutRows(value, [], "synthetic-owner", {}).workout;
  assert.equal(map({...activity, name:"Afternoon fixture"}).sport,"strength");
  assert.equal(map(activity).sport,"hyrox");
  assert.equal(map({...activity, sport_type:"WeightTraining"}).sport,"strength");
  assert.equal(map({...activity, sport_type:"Run"}).sport,"running");
});

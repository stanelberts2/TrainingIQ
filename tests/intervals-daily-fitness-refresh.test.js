import { test } from "node:test";
import assert from "node:assert/strict";
import { refreshExistingIntervalsFitness } from "../supabase/functions/trainingiq-provider-refresh/wellness.js";

const mock = (prior = { date: "2026-12-08" }, payload = [], writeError = null) => {
  const writes = [], requests = [], owners = [];
  const client = {
    from(table) {
      assert.equal(table, "intervals_icu_fitness_daily");
      return {
        select() { return this; },
        eq(key, value) { assert.equal(key, "user_id"); owners.push(value); return this; },
        limit(n) { assert.equal(n, 1); return this; },
        maybeSingle: async () => ({ data: prior }),
        upsert: async (rows, opts) => { writes.push({ rows, opts }); return { error: writeError }; },
      };
    },
  };
  const fetchJson = async (url) => { requests.push(new URL(url)); return payload; };
  const config = { client, fetchJson, owner: "fixture-owner", athleteId: "i123", authorization: "fixture", now: new Date("2026-12-09T23:05:00Z") };
  return { config, writes, requests, owners };
};

test("refreshes only bounded valid dates and allows a measured zero", async () => {
  const { config, writes, requests, owners } = mock(undefined, [
    { id: "2026-12-09", ctl: 0, atl: 12, extra: "not persisted" },
    { id: "2026-12-10", ctl: 22, atl: 12, form: 3, rampRate: 1, ctlLoad: 0, atlLoad: 10 },
    { id: "2026-12-08", ctl: null, atl: 12 },
    { id: "2026-12-07", ctl: 5, atl: 8 },
    { id: "2026-12-07", ctl: 6, atl: 8 },
    { id: "2026-12-11", ctl: 2, atl: 3 },
    { id: "2026-11-26", ctl: 2, atl: 3 },
    null,
  ]);
  assert.deepEqual(await refreshExistingIntervalsFitness(config), { status: "complete", records: 2 });
  assert.deepEqual(owners, ["fixture-owner"]);
  assert.equal(requests[0].pathname, "/api/v1/athlete/i123/wellness");
  assert.equal(requests[0].searchParams.get("oldest"), "2026-11-27");
  assert.equal(requests[0].searchParams.get("newest"), "2026-12-10");
  assert.equal(requests[0].searchParams.get("fields"), "id,ctl,atl,rampRate,ctlLoad,atlLoad");
  assert.deepEqual(writes, [{ opts: { onConflict: "user_id,date" }, rows: [
    { user_id: "fixture-owner", date: "2026-12-09", ctl: 0, atl: 12, form: -12, ramp_rate: null, ctl_load: null, atl_load: null, fetched_at: "2026-12-09T23:05:00.000Z" },
    { user_id: "fixture-owner", date: "2026-12-10", ctl: 22, atl: 12, form: 3, ramp_rate: 1, ctl_load: 0, atl_load: 10, fetched_at: "2026-12-09T23:05:00.000Z" },
  ] }]);
});

test("does not fetch an unenrolled owner or overwrite data with empty metrics", async () => {
  const unenrolled = mock(null);
  assert.deepEqual(await refreshExistingIntervalsFitness(unenrolled.config), { status: "not_enrolled", records: 0 });
  assert.deepEqual(unenrolled.requests, []);
  const empty = mock(undefined, [{ id: "2026-12-09", ctl: "", atl: null }]);
  assert.deepEqual(await refreshExistingIntervalsFitness(empty.config), { status: "empty", records: 0 });
  assert.deepEqual(empty.writes, []);
});

test("surfaces errors to the isolated job outcome without inventing success", async () => {
  const request = mock();
  request.config.fetchJson = async () => { throw Error("provider_http_503"); };
  await assert.rejects(() => refreshExistingIntervalsFitness(request.config), /provider_http_503/);
  const rejected = mock(undefined, [{ id: "2026-12-10", ctl: 20, atl: 10 }], { code: "denied" });
  await assert.rejects(() => refreshExistingIntervalsFitness(rejected.config), /wellness_write_failed/);
});

test("the scheduled edge handler keeps activity refresh intact when wellness is unavailable", async () => {
  const { readFile } = await import("node:fs/promises");
  const { stripTypeScriptTypes } = await import("node:module");
  const source = await readFile(new URL("../supabase/functions/trainingiq-provider-refresh/index.ts", import.meta.url), "utf8");
  const code = stripTypeScriptTypes(source.replace(/^import .*;$/gm, ""));
  let handler;
  const calls = [], writes = [];
  const client = {
    rpc: async () => ({ data: [{ user_id: "fixture-owner" }] }),
    from(table) {
      return {
        select() { return this; },
        eq() { return this; },
        limit() { return this; },
        single: async () => ({ data: { kind: "refresh" } }),
        maybeSingle: async () => ({ data: table === "data_sources" ? {} : { date: "2026-12-08" } }),
        update(values) { writes.push([table, values]); return this; },
        upsert: async (values) => { writes.push([table, values]); return {}; },
      };
    },
  };
  const Deno = { serve: (fn) => { handler = fn; }, env: { get: (name) => name === "INTERVALS_ICU_ATHLETE_ID" ? "i123" : "fixture" } };
  const fetch = async (url) => {
    const p = new URL(url).pathname;
    calls.push(p);
    if (p.endsWith("/wellness")) return new Response("", { status: 503 });
    return new Response(JSON.stringify(p.startsWith("/api/v1") ? [{ id: "fixture-intervals-id" }] : []));
  };
  new Function("Deno", "createClient", "getValidStravaToken", "normalizeStrava", "normalizeIntervals", "deduplicate", "recentRange", "refreshExistingIntervalsFitness", "fetch", code)(
    Deno, () => client, async () => "fixture-token", (row) => row, (row) => ({ activity_id: row.id }), (rows) => rows,
    () => ({ start: "2026-12-01", end: "2026-12-10" }), refreshExistingIntervalsFitness, fetch,
  );
  const invalid = await handler(new Request("https://example.test/refresh", { method: "POST", body: "{}" }));
  assert.equal(invalid.status, 401);
  assert.deepEqual(calls, []);
  const res = await handler(new Request("https://example.test/refresh", { method: "POST", body: JSON.stringify({ job_id: "00000000-0000-0000-0000-000000000000", ticket: "a".repeat(64) }) }));
  assert.deepEqual(await res.json(), { status: "complete" });
  assert.equal(calls.filter((p) => p.endsWith("/wellness")).length, 1);
  assert.ok(writes.some(([table]) => table === "trainingiq_provider_activity_snapshot"));
  assert.ok(!writes.some(([table]) => table === "intervals_icu_fitness_daily"));
  const job = writes.find(([table]) => table === "trainingiq_provider_refresh_jobs")[1];
  assert.deepEqual(job.result.intervals_fitness, { status: "failed", records: 0 });
  assert.equal(job.result.intervals_icu.status, "complete");
});

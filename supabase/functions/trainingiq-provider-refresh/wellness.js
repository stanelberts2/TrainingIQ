const dateFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Amsterdam" });

function shiftDay(day, offset) {
  const ms = Date.parse(day + "T00:00:00Z");
  return new Date(ms + offset * 86_400_000).toISOString().slice(0, 10);
}

const numeric = (value) => typeof value === "number" && Number.isFinite(value) ? value : null;

export async function refreshExistingIntervalsFitness({ client, owner, athleteId, authorization, fetchJson, now = new Date() }) {
  // Extend an existing import only; this job must not opt in different accounts.
  const prior = await client.from("intervals_icu_fitness_daily").select("date")
    .eq("user_id", owner).limit(1).maybeSingle();
  if (prior.error) throw Error("wellness_lookup_failed");
  if (!prior.data) return { status: "not_enrolled", records: 0 };

  const newest = dateFormat.format(now);
  const oldest = shiftDay(newest, -13);
  const params = new URLSearchParams({ oldest, newest, fields: "id,ctl,atl,rampRate,ctlLoad,atlLoad" });
  const raw = await fetchJson("https://intervals.icu/api/v1/athlete/" + athleteId + "/wellness?" + params, authorization);
  const rows = new Map(), duplicates = new Set();
  for (const row of raw) {
    const date = row?.id;
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < oldest || date > newest) continue;
    if (!Number.isFinite(Date.parse(date)) || shiftDay(date, 0) !== date) continue;
    const ctl = numeric(row.ctl), atl = numeric(row.atl);
    if (ctl === null || atl === null || ctl < 0 || atl < 0 || duplicates.has(date)) continue;
    if (rows.has(date)) {
      rows.delete(date);
      duplicates.add(date);
      continue;
    }
    rows.set(date, {
      user_id: owner, date, ctl, atl,
      form: numeric(row.form) ?? ctl - atl,
      ramp_rate: numeric(row.rampRate),
      ctl_load: numeric(row.ctlLoad),
      atl_load: numeric(row.atlLoad),
      fetched_at: now.toISOString(),
    });
  }
  if (!rows.size) return { status: "empty", records: 0 };
  const saved = await client.from("intervals_icu_fitness_daily")
    .upsert([...rows.values()], { onConflict: "user_id,date" });
  if (saved.error) throw Error("wellness_write_failed");
  return { status: "complete", records: rows.size };
}

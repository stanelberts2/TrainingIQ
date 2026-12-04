import assert from "node:assert/strict";
import { chromium } from "playwright";

const mock = `
const owner = "11111111-1111-1111-1111-111111111111";
const workouts = [
  { id: "erg-fixture", user_id: owner, source: "manual", date: "2026-11-30", sport: "hyrox",
    title: "Metercontrole fixture", workout_type: "hyrox", duration_min: 60, distance_km: 8,
    raw_payload: {}, workout_laps: [], workout_segments: [
      { segment_index: 1, segment_type: "ski_erg", name: "Ski station", duration_seconds: 240,
        distance_meters: 1000, raw_payload: { distanceSource: "erg_console", recordedDistanceMeters: 1000 } },
      { segment_index: 2, segment_type: "row_erg", name: "Row station", duration_seconds: 250,
        distance_meters: 1000, raw_payload: { manualPace500: "2:05" } }
    ] },
  { id: "title-only", user_id: owner, source: "manual", date: "2026-11-29", sport: "hyrox",
    title: "HYROX SkiErg 1000 m / RowErg 1000 m", workout_type: "hyrox", duration_min: 60, distance_km: 8,
    raw_payload: {}, workout_laps: [], workout_segments: [] }
];
class Query {
  constructor(table){this.table=table;this.filters=[];}
  select(){return this;}
  eq(key,value){this.filters.push(row=>row[key]===value);return this;}
  gte(){return this;}
  is(){return this;}
  in(){return this;}
  order(){return this;}
  range(){return this;}
  limit(){return this;}
  maybeSingle(){this.one=true;return this;}
  then(resolve,reject){
    const rows = this.table==="workouts"?workouts.filter(row=>this.filters.every(fn=>fn(row))):[];
    return Promise.resolve({data:this.one?rows[0]??null:rows,error:null}).then(resolve,reject);
  }
}
export function createClient(){
  return {
    from: table => new Query(table),
    rpc: async () => ({data:"complete",error:null}),
    auth: {getUser:async()=>({data:{user:{id:owner,email:"fixture@example.invalid"}},error:null}),
      getSession:async()=>({data:{session:null},error:null})},
    functions:{invoke:async()=>({data:{},error:null})}
  };
}
`;
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
});
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("https://cdn.jsdelivr.net/**", request => request.fulfill({
    status: 200, contentType: "application/javascript", headers: { "access-control-allow-origin": "*" }, body: mock,
  }));
  await page.route("https://*.supabase.co/**", request => request.abort());
  await page.addInitScript(() => {
    localStorage.setItem("trainiq-clean-workouts", "[]");
    localStorage.setItem("trainiq-last-auto-sync-at", new Date().toISOString().slice(0, 10));
  });
  await page.goto(process.env.TRAININGIQ_URL || "http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  await page.locator("body.is-authenticated").waitFor();
  await page.locator('.nav-item[data-view="workouts"]').click();
  await page.locator('#workoutList [data-workout-id="erg-fixture"]').click();
  const summary = page.locator("#workoutDetailContent [data-measured-erg]");
  await summary.waitFor({ state: "visible" });
  const ski = summary.locator("article").filter({ hasText: "SkiErg" });
  assert.match(await ski.textContent(), /4:00.*1000 m.*2:00\/500m/s);
  const row = summary.locator("article").filter({ hasText: "RowErg" });
  assert.match(await row.textContent(), /4:10.*onbekend.*geen gemeten tempo/s);
  const station = page.locator("#workoutDetailContent .workout-detail-row").filter({ hasText: "Row station" });
  assert.match(await station.textContent(), /1000 m \(niet geverifieerd\)/);
  assert.doesNotMatch(await station.textContent(), /\/km|\/500m/);
  await page.locator("#workoutDetailBackButton").click();
  await page.locator('#workoutList [data-workout-id="title-only"]').click();
  await page.locator("#workoutDetailContent .workout-detail-hero").getByText("HYROX SkiErg 1000 m / RowErg 1000 m", { exact: true }).waitFor();
  assert.equal(await summary.count(), 0);
  assert.deepEqual(errors, []);
  console.log("Measured erg browser smoke passed");
} finally {
  await browser.close();
}

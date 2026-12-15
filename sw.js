// Network-first for public static app assets; never cache authentication or private API responses.
const CACHE_PREFIX = "trainiq-";
const CACHE_NAME = "trainiq-privacy-v6";
const APP_FILES = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./styles.css?v=pages-release-v2",
  "./app.js?v=pages-release-v2",
  "./styles.css?v=icu-hover-9",
  "./app.js?v=icu-hover-9",
  "./styles.css?v=strength-logbook-2",
  "./app.js?v=analysis-overview-2",
  "./data/v2Dashboard.js?v=icu-hover-9",
  "./data/v1Workspace.js?v=review-2026-12-08",
  "./manifest.webmanifest",
  "./icon.svg",
  "./data/analysisBlocks.js",
  "./data/analysisClassification.js",
  "./data/analysisLapRoles.js",
  "./data/analysisLaps.js",
  "./data/analysisRouting.js",
  "./data/criticalSpeed.js",
  "./data/criticalSpeedEvidence.js",
  "./data/dailySyncPolicy.js",
  "./data/ergMeasuredSummary.js",
  "./data/garminConnection.js",
  "./data/garminStatusMessage.js",
  "./data/historicalComparableWorkouts.js",
  "./data/hyroxStationHistory.js",
  "./data/intervalPeriodProgress.js",
  "./data/intervalProgress.js",
  "./data/metricRegistry.js",
  "./data/oauthConsent.js",
  "./data/overUnderDetection.js",
  "./data/performanceEvidence.js",
  "./data/performanceQualification.js",
  "./data/qualifiedPerformance.js",
  "./data/recoveryLoadEvidence.js",
  "./data/runningProgressSummary.js",
  "./data/sourceClassification.js",
  "./data/strengthDraftSync.js",
  "./data/strengthLiveLog.js?v=completed-delete-1",
  "./data/strengthLiveLog.js",
  "./data/strengthLogModel.js",
  "./data/strengthMuscleVolume.js",
  "./data/strengthWeeklyVolume.js",
  "./data/supabaseWorkoutMapper.js",
  "./data/supabaseWorkoutStore.js",
  "./data/thresholdEffortBlocks.js",
  "./data/thresholdFitEvidence.js",
  "./data/thresholdMetrics.js",
  "./data/v1Helpers.js",
  "./data/v1Workspace.js",
  "./data/v2Dashboard.js",
  "./data/v2Helpers.js",
  "./data/vo2Metrics.js",
  "./data/workoutComparability.js",
  "./data/workoutIntent.js",
  "./data/workoutModel.js",
  "./data/workoutStore.js",
  "./data/workoutStructureReview.js",
  "./data/z2PeriodProgress.js",
  "./data/zoneProfile.js",
  "./lib/supabase.js"
];
const APP_SCOPE = new URL(self.registration.scope);
const APP_ASSETS = new Set(APP_FILES.map(path=>new URL(path,APP_SCOPE).href));

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_FILES)).then(()=>self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys()
    .then(keys=>Promise.all(keys.filter(key=>key.startsWith(CACHE_PREFIX)&&key!==CACHE_NAME).map(key=>caches.delete(key))))
    .then(()=>self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== APP_SCOPE.origin || !url.pathname.startsWith(APP_SCOPE.pathname) || url.hash) return;
  const staticAsset=APP_ASSETS.has(url.href);
  // Only precisely enumerated versioned assets may carry a query.
  // Never intercept OAuth/recovery routes or query-bearing navigations.
  if(url.pathname===new URL("./oauth.html",APP_SCOPE).pathname || (url.search&&(!staticAsset||event.request.mode==="navigate"))) return;
  const navigation=event.request.mode==="navigate";
  if(!staticAsset&&!navigation)return;

  event.respondWith(fetch(event.request).then(response=>{
    if(staticAsset&&response.ok&&response.type==="basic"&&!response.redirected){
      const copy=response.clone();
      // A cache quota or write error must not turn a successful network response into an error.
      event.waitUntil(caches.open(CACHE_NAME).then(cache=>cache.put(event.request,copy)).catch(()=>{}));
    }
    return response;
  }).catch(async()=>{
    const cache=await caches.open(CACHE_NAME);
    if(staticAsset){
      const cached=await cache.match(event.request);
      if(cached)return cached;
    }
    if(navigation){
      const shell=await cache.match("./index.html");
      if(shell)return shell;
    }
    return Response.error();
  }));
});

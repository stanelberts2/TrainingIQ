# Running progress reliability audit

Date: 2026-09-08. Scope: workout performance and structure progress.

## Outcome

PARTIAL / ARCHITECTURE DECISION REQUIRED. Three deterministic data-handling defects
are repaired. A new six-category trend/confidence model has NOT been implemented.
The instruction to stop at architectural uncertainty applies: neither the repository
documentation nor the current metric registry defines the evidence standard for
"clear" versus "probable" progress. No scientific thresholds were invented.

## Inspection and existing architecture

Inspected README.md, NEXT_STEPS.md, ANALYSIS_MODELS_REPORT.md, PROJECT_AUDIT_INPUT.md;
central comparability, historical retrieval, interval progress, interval period progress,
Z2 period progress, running summary, evidence and qualification modules; metric and lap
helper contracts; their tests; and the progress callers in app.js.
The general project documentation describes the older June architecture and is not a
specification of the newer central progress helpers.

### Workout detail

app.js renderWorkoutComparabilityDebug calls getIntervalProgress and
getIntervalPeriodProgress. For z2_run it uses getZ2PeriodProgress instead.
renderRunningProgressSummaryDebug uses getRunningProgressSummary, which chooses
independent latest supported endpoints and maps existing period outputs.

getWorkoutComparability checks supported route, running subtype, same family,
same structure and same target work distance or duration. Exact requires equal rep
count. Distance similar allows abs(repsA - repsB) / max(repsA, repsB) <= 0.25.
Time similar allows at most one rep difference. Threshold rep count comes from
getAnalysisBlocks, falling back to route.reps when there are no blocks; VO2 uses
route.reps. These are not guarantees of complete measured work data.

getHistoricalComparableWorkouts selects strictly earlier calendar dates within 183
days. Results are exact first and similar second, newest first. getIntervalProgress
uses the latest three exact sessions as baseline; one historical session is limited,
two or more are comparable. Similar sessions do not enter the performance baseline.

getIntervalPeriodProgress selects exact sessions within 183 days, including selected.
Six or more: first three versus last three; four/five: first two versus last two;
three: first versus last; fewer: no comparison. Five sessions are called comparable,
three/four limited. Session metric averages are unweighted means. These are period
differences, not a fitted statistical trend.

Z2 period selection uses z2_run and total duration within +/-20% of selected duration.
Grouping follows the same first/last group policy. It reports pace, HR, speed/HR
efficiency and decoupling. It does not make an improved/declined conclusion.

### Older Analysis screen

renderIntensityFamilyPanel -> intensitySessions -> vo2SessionMetrics /
thresholdSessionMetrics -> intensityStats -> renderIntensityProgressCards ->
intensityProgressVerdict. The family-wide period cards do NOT use
getWorkoutComparability; comparableIntensitySessions only filters a separate rep
comparison using legacy profileKey. Family cards can mix 400m and 1000m sessions.
intensityTrendData produces calendar-month aggregates using the same legacy stats.

intensityStats flattens rows from multiple workouts, then subtracts the first row's
pace from the last row's pace to form decaySeconds. This is not the central
within-workout first-third/last-third metric and depends on row/session order.
intensityProgressVerdict uses a 5 s/km threshold and decay thresholds, substitutes
zero for absent inputs, and can show "Progressie zichtbaar" or "Stabiel" without
central structure/evidence gating. The legacy Z2 verdict has its own pace/HR/efficiency
rules and numeric match score.

## Evidence and confidence

PerformanceEvidence transports metric provenance, formula version, comparability,
quality and optional uncertainty. Available metrics normally receive unknown quality;
missing values/automatic laps receive partial quality. It is not a quality validator.
Existing progress engines do not consume this evidence object or gate by its quality.
analysisConfidence in app.js returns hoog based largely on duration, known family,
pace or HR, and presence of laps. This is data availability, not confidence in a trend.
The separate z2MatchConfidence uses sample count and a legacy numeric match score.

Qualified performance/race/test eligibility is for maximal performance modelling and
CS. Requiring that qualification for ordinary training progress would incorrectly
exclude the VO2/threshold training sessions requested here. No such requirement added.

## Reproduced defects and repairs

1. intervalProgress.validNumber and intervalPeriodProgress.validNumber converted
   null decay to 0. Repaired with strict finite-number validation. Real zero remains
   valid. A two-work-block threshold session retains missing decay through aggregation.
2. Historical retrieval counted the same stable workout ID more than once. One
   historical workout repeated three times produced comparable with three samples.
   Repaired with ID deduplication (last loaded version wins, matching period helpers).
   It now produces limited_data and one historical sample. Different source IDs for
   the same physical activity remain an upstream identity limitation; no fuzzy merge.
3. Period metadata formatted local midnight as UTC and reported 2026-08-19 for a
   selected 2026-08-20 workout in Brussels. Progress calendar dates and day arithmetic
   now use UTC consistently in historical, interval-period and Z2-period helpers.
   Boundary: 2026-02-18 through 2026-08-20 for 183 days. No metric formula changed.

## Remaining risks / required decisions

- Synthetic VO2 6x1000, identical pace, 120s versus 180s recovery returns exact.
  No recovery duration, active/passive recovery, per-gap sequence or work/rest ratio
  gates exist in central comparability. A policy for tolerance and missing recovery
  must be specified; a reliable average alone does not describe set structure.
- Total valid work distance/duration and missing work segments are not compared.
  Detection can select a smaller coherent subset; comparing it with a complete
  session can create survivorship bias. The existing threshold metric regression
  also shows recovery changes can affect selected work pace. Do not hide this in
  a progress wrapper; resolve the failing input contract first.
- Family/structure equality cannot establish equal effort, HR reliability or sensor
  quality. Filtering by the observed performance change itself could remove true
  improvement/regression. Pace must remain an outcome; effort context needs an
  explicit, independent definition.
- Same pace/lower HR is a factual pair of metrics, not automatically demonstrated
  fitness improvement. More reps is volume evidence, not directly faster performance.
  Decide how these channels should be reported separately and combined, if at all.
- No specified minimum evidence, measurement-noise margin, consistency requirement,
  HR coverage rule or disagreement policy exists for six-category conclusions.
  Existing 5 s/km/2 bpm UI rules do not establish clear/probable certainty.
- Missing-data zero substitution remains in old app.js verdict/statistics code.
  Existing central fixes do not migrate those screens.
- Progress does not retain a complete excluded-workout ledger; historical counts are
  capped result counts. Existing debug shows selected groups, but no defensible final
  trend confidence. No additional misleading debug verdict has been added.
- Quality has multiple meanings: saved legacy rawPayload.analysis.quality versus
  derived evidence.dataQuality versus manual exclude flags. Saved quality snapshots
  may be stale; an authoritative quality contract must be chosen before gating.
- Same-date workouts lack ordering in these date-only comparisons; differing metric
  availability can mean pace and HR group averages use different sessions.

## Validation

Executed after repairs: 17/17 new named regression tests pass; npm test reports
47 passes and the same four baseline failures (51 runner test entries, including
legacy file-level tests). npm run build and git diff --check pass. No local commit
was made because the requested all-relevant-checks-green condition is not satisfied.
No push, deployment, external API change or production-data write was performed.

tests/progressReliability.test.js adds named VO2/threshold scenarios for faster,
slower and stable pace, lower HR at equal pace, similar rep counts, distinct distances,
duplicate historical IDs, missing decay and genuine zero decay. UTC/Brussels/Los
Angeles checks cover the selected calendar date and exact 183-day boundary.

Recovery, incomplete-lap and poor-evidence conclusion tests cannot be claimed passed:
the required conclusion policy is not implemented. Existing baseline failures in
classification, lap roles, historical selection and threshold metrics remain visible.
Do not change expectations simply to achieve a green suite.

## Manual verification and next step

No production workout data was fetched or modified. Suggested checks refer to workouts
identified by the user in this conversation, not independently verified stored records:

- 19 Aug 2026, VO2 18x400 R:1': compare only another 400m session; contrast the main
  Analysis family card with the selected workout's exact-structure period debug.
- The user's VO2 6x1000: inspect real work reps and recovery durations in every
  selected baseline session before trusting the displayed pace improvement.
- The user's threshold 2x10: when only two reconstructed blocks exist, decay should
  remain unavailable, not zero in baseline/recent aggregation.
- The user's 60-minute Z2: verify date labels, full duration selection and missing
  decoupling sample counts. Date/window corrections do not alter its metric formulas.

First approve one canonical structure-progress path for the visible Analysis cards
(recommended: existing central helpers), and define the evidence/recovery/HR and
clear/probable rules with versioned policy. Resolve the work-block contract failures
before claiming reliable performance trends. Then implement the missing scenarios
against that policy. No commit unless relevant checks are green; no push/deployment.

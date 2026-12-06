# Functional release checklist

## Implemented in the December functional review
- Station observations for all eight HYROX stations. Compare recorded workload, context and representation; incomplete evidence is not an official PR.
- Calendar-week muscle volume and conservative exact exercise aliases.
- Week/month plan adherence based on explicit links and paired measurements. Unlinked is not missed.
- Known different interval recovery sequences are excluded from exact baseline comparisons; unknown recovery remains explicitly unverified.
- Mixed interval periods are descriptive, not proof of fitness improvement.
- Two seven-day recovery periods, with measured training load and missing-day coverage.
- Historical provider threshold settings remain separate from personal reference tests.
- Static offline cache includes versioned entrypoints and local modules. Authenticated cloud features still need connectivity.
- Bounded Garmin token-service 5xx retry in the existing scheduler, with a cooldown and no retry on 401/403/429.

## Acceptance checks
1. Signed-in cloud access: open actual workout, station history, strength history, plans and recovery.
2. On phone and tablet, check the preferred layout, hierarchy, navigation and density. Styling decisions are reserved for user review.
3. Exercise an ordinary strength session and confirm it persists, syncs and can be corrected; browser tests use synthetic data.
4. Verify any unusual source structure against original evidence before merging or reclassifying.
5. Confirm the next scheduled Garmin sync and backfill succeed; failed upstream requests are not a successful import.

## Remaining engineering backlog
- Actual Garmin import requires provider success. Do not retry repeatedly or request a new credential solely for a 5xx response.
- Evidence-constrained race comparisons and predictions, compromised versus continuous run comparisons, complete station records and source review.
- Historical physiological threshold measurements (provider settings are not measurements).
- User-specific muscle mappings and phase-level strength reports; explicit data linkage needed.
- Adaptive coaching and training-plan generation with transparent decision policy and appropriate evidence.
- Full offline authenticated functionality, private repository/public hosting strategy, password and database performance hardening, backup coverage and restoration verification.

No private user records, credentials, or personal training measurements belong in this public checklist.

# TrainingIQ V1 release checklist

## Scope
Preserve approved Z2 analysis and Strava synchronization. No new performance models or redesign.

## Implemented in this branch
- Logbook title/note search, type/date/sport filters, reset and counts.
- Owner-scoped personal note and display type, separate from Strava workout metadata.
- JSON workout and personal workspace exports (not a full database backup).
- Calendar and weekly session copying, planned sessions, phase selection, explicit linking to actual workouts and comparison of minutes/distance.
- Goals/competition dates, countdown, manual progress tracking and PR management.
- Knowledge entries with categories, source URL, summary, takeaways and context theme.
- Existing UI classes, narrow-screen wrapping, confirmation for sample-data reset.
- Unit tests for V1 helpers and non-deploying CI.

## Release gates
- Run npm ci, npm test and npm run build on CI; inspect results.
- Test schema proposal in an isolated Supabase database; validate grants, ownership, cross-user FK rejection, duplicate-link rejection, and cascade behavior.
- Validate signed-in CRUD, logout/account switching, mobile layouts, browser refresh and data export.
- Verify manual note persists across a Strava reimport, and Z2 output is unchanged.
- Only then apply additive schema to production, merge and verify Pages deployment.

## Known limitations
- Calendar supports week copying, not automatic recurring sessions or automatic completion matching.
- Goals and PRs are manually maintained. No automatic performance analytics.
- Knowledge context themes are labels, not an AI retrieval engine.
- Full backup/restore and measured performance improvements are not implemented.
- Existing PWA and existing analysis/classification are retained.
- SQL proposal is not applied; new tables are required before the new panels can be used.

## V1 follow-up
- Conservative automatic completion suggestions (same day, sport, target and one-to-one uniqueness); confirm before writing.
- Paginated cloud loading avoids the default row ceiling.
- Mobile service worker registration. Offline login/cloud writes not supported.

Service worker excludes query-bearing navigation to avoid caching authentication callback URLs. Matching requires explicit confirmation, preserving manually linked sessions.

## Backup follow-up
- Owner-scoped cloud export of workouts, laps, segments, streams, detected intervals and workspace rows; no provider credentials.
- Additive restore of missing workspace rows only, same account, duplicate conflicts skipped and failures reported. No workout re-import or full database recovery in browser. Use managed database backup/recovery for disaster recovery.

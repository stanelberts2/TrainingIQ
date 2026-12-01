# Garmin recovery sync
- Data source: official Garmin Connect Personal API, existing GARMIN_PERSONAL_API_KEY Edge secret.
- Owner is pinned by garmin_personal_owner. No browser/service key exposure.
- Scheduled job creates single-use random ticket (only hash stored), service-role RPC claims atomically.
- Data in garmin_recovery_batches (private owner-scoped source payload by range) and garmin_recovery_daily (owner/source/date). Daily parsing intentionally conservative, no synthetic values.
- No changes to Strava, Z2 or workout records.
- Initial validation: one bounded historical range; enable daily job only after genuine Garmin response. Limit 28 days per call; 90-day history target if API permits. ChatGPT's existing Supabase connector can read these tables; no new public MCP server required.

## ChatGPT read model
Use public.garmin_recovery_overview for daily source metrics. Missing readings remain NULL. Generic vs cycling VO2max are separate. No calculated Training Readiness or lactate threshold is invented. The view is security_invoker and grants read-only owner-scoped access.

## Production rollout
- 90 calendar days (2026-09-03 through 2026-12-01) imported and queried successfully from the Garmin API. HRV, sleep, resting HR, stress and Body Battery each have 90 populated days. VO2max is only available on measurement dates.
- Cron job `garmin-recovery-daily` runs once at 07:00 Europe/Amsterdam, refreshing the last three calendar dates. PostgreSQL cron timezone verified GMT; DST handled by the local-hour condition. Manual invocation path tested; the first calendar-scheduled run is still pending.
- Job status is visible to project administrators in `garmin_sync_jobs`, and no anonymous/client write privileges are granted to recovery tables. The existing authorized ChatGPT Supabase connector can query `garmin_recovery_overview` directly. No standalone ChatGPT app has been created.

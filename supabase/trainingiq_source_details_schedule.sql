-- Independent detail backfill: each run imports at most one activity per provider.
-- Shared job lock prevents concurrent source refresh jobs.
select cron.schedule('trainingiq-source-details','40 7,13,19 * * *','select public.enqueue_trainingiq_source_details();');

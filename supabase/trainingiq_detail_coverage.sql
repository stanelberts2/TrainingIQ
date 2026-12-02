create view public.trainingiq_detail_coverage with (security_invoker=true) as
select user_id,provider,activity_id,detail_status,jsonb_array_length(points) as point_count,jsonb_array_length(intervals) as interval_count,fetched_at from public.trainingiq_source_details;
revoke all on public.trainingiq_detail_coverage from public,anon,authenticated,service_role;
grant select on public.trainingiq_detail_coverage to authenticated,service_role;
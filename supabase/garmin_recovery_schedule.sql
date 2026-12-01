-- Activate only after a genuine Garmin import has succeeded.
select cron.schedule('garmin-recovery-daily','0 5,6 * * *',$job$
select case when extract(hour from now() at time zone 'Europe/Amsterdam')=7
 then public.enqueue_garmin_sync((now() at time zone 'Europe/Amsterdam')::date-2,(now() at time zone 'Europe/Amsterdam')::date)
 else null end;
$job$);
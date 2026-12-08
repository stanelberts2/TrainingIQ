create table public.intervals_icu_fitness_daily (
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null,
  ctl numeric,
  atl numeric,
  form numeric,
  ramp_rate numeric,
  ctl_load numeric,
  atl_load numeric,
  fetched_at timestamptz not null default now(),
  primary key (user_id, date)
);

alter table public.intervals_icu_fitness_daily enable row level security;

create policy "Users can read their own Intervals.icu fitness"
  on public.intervals_icu_fitness_daily
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.intervals_icu_fitness_daily from anon, authenticated;
grant select on public.intervals_icu_fitness_daily to authenticated;

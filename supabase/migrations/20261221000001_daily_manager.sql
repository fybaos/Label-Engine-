-- =============================================================================
-- The Daily Manager: each morning's checks, from the build plan's AI layer.
-- Rules decide; each finding becomes one task on Today, once, never twice.
--   * a release coming up with no launch plan
--   * a release coming up with no artwork, or no UPC
--   * a split sheet out for signatures for more than three days
--   * a quote sent more than three days ago with no answer
--   * a release one week old: look at week one and decide where to push
-- It runs once a day per label, when a label admin opens the app (and later
-- from the worker's schedule). It only adds tasks; it never sends anything.
-- =============================================================================

create table public.daily_checks (
  org_id      uuid not null references public.organizations (id) on delete cascade,
  check_key   text not null check (char_length(check_key) between 1 and 120),
  task_id     uuid references public.tasks (id) on delete set null,
  created_at  timestamptz not null default now(),
  primary key (org_id, check_key)
);

create table public.daily_runs (
  org_id   uuid not null references public.organizations (id) on delete cascade,
  run_on   date not null,
  added    integer not null default 0 check (added >= 0),
  ran_at   timestamptz not null default now(),
  primary key (org_id, run_on)
);

alter table public.daily_checks enable row level security;
alter table public.daily_runs enable row level security;

create policy daily_checks_read on public.daily_checks for select to authenticated using (private.is_member(org_id));
create policy daily_runs_read on public.daily_runs for select to authenticated using (private.is_member(org_id));

revoke all on public.daily_checks, public.daily_runs from anon, authenticated;
grant select on public.daily_checks, public.daily_runs to authenticated;

/** What the morning checks would add today, for one label. */
create or replace function private.daily_findings(p_org uuid, p_today date)
returns table (check_key text, artist_id uuid, title text, details text, priority public.task_priority, due_on date)
language sql stable security definer set search_path = '' as $$
  -- A release in the next 8 weeks with no launch plan.
  select 'plan:' || r.id, r.artist_id,
         left(format('Make the launch plan for “%s”', r.title), 200),
         'Open the release''s launch page and tap Put the plan on Today. It times every step from the release date.',
         'high'::public.task_priority, p_today
  from public.releases r
  where r.org_id = p_org and r.release_date between p_today and p_today + 56
    and not exists (select 1 from public.launch_steps s where s.release_id = r.id)
  union all
  -- No artwork within 6 weeks.
  select 'artwork:' || r.id, r.artist_id,
         left(format('Add the artwork for “%s”', r.title), 200),
         '3000 x 3000, no social handles, website addresses or promo text on it. Stores need it before delivery.',
         'high', least(r.release_date - 28, p_today + 3)
  from public.releases r
  where r.org_id = p_org and r.release_date between p_today and p_today + 42 and r.artwork_path is null
  union all
  -- No UPC within 4 weeks.
  select 'upc:' || r.id, r.artist_id,
         left(format('Get the UPC for “%s”', r.title), 200),
         'Your distributor issues it when you deliver. Add it to the release so society files and links match.',
         'normal', least(r.release_date - 7, p_today + 3)
  from public.releases r
  where r.org_id = p_org and r.release_date between p_today and p_today + 30 and r.upc is null
  union all
  -- A split sheet waiting on signatures for more than 3 days.
  select 'split:' || s.id, w.artist_id,
         left(format('Chase signatures on the “%s” split sheet', w.title), 200),
         'Some writers haven''t signed yet. Send them their own signing link again from the song''s split sheet.',
         'normal', p_today
  from public.split_sheets s
  join public.works w on w.id = s.work_id
  where s.org_id = p_org and s.status = 'out' and s.sent_at < now() - interval '3 days'
  union all
  -- A quote with no answer after 3 days.
  select 'quote:' || j.id, j.artist_id,
         left(format('Follow up the quote for “%s”', j.title), 200),
         'The quote went out more than three days ago. A short, friendly message often books it.',
         'normal', p_today
  from public.jobs j
  where j.org_id = p_org and j.stage = 'quoted' and j.quote_sent_at < now() - interval '3 days'
  union all
  -- Week one is over.
  select 'week1:' || r.id, r.artist_id,
         left(format('Look at week one of “%s”', r.title), 200),
         'Which country, platform and clip moved it? Make more of what worked, and put ads and posts where it''s moving.',
         'normal', p_today
  from public.releases r
  where r.org_id = p_org and r.release_date between p_today - 10 and p_today - 7
$$;

create or replace function public.run_daily_checks(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_tz     text;
  v_today  date;
  v_added  integer := 0;
  v_task   uuid;
  r        record;
begin
  if not private.has_role(p_org, array['label_admin']::public.app_role[]) then
    raise exception 'Only a label admin can run the daily checks';
  end if;
  select o.home_timezone into v_tz from public.organizations o where o.id = p_org;
  v_today := (now() at time zone coalesce(v_tz, 'UTC'))::date;

  insert into public.daily_runs (org_id, run_on) values (p_org, v_today) on conflict do nothing;
  if not found then
    return 0;  -- already ran today
  end if;

  for r in select * from private.daily_findings(p_org, v_today) loop
    insert into public.daily_checks (org_id, check_key) values (p_org, r.check_key) on conflict do nothing;
    if found then
      insert into public.tasks (org_id, artist_id, title, details, priority, due_at, source, created_by)
      values (p_org, r.artist_id, r.title, r.details, r.priority,
              ((r.due_on)::timestamp + interval '12 hours') at time zone coalesce(v_tz, 'UTC'),
              'agent', auth.uid())
      returning id into v_task;
      update public.daily_checks c set task_id = v_task where c.org_id = p_org and c.check_key = r.check_key;
      v_added := v_added + 1;
    end if;
  end loop;

  update public.daily_runs set added = v_added where org_id = p_org and run_on = v_today;
  return v_added;
end;
$$;

revoke all on function private.daily_findings(uuid, date) from public, anon, authenticated;
revoke all on function public.run_daily_checks(uuid) from public, anon;
grant execute on function public.run_daily_checks(uuid) to authenticated;

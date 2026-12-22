-- =============================================================================
-- Fyba OS — the engine: what the app does every day on its own.
--
-- The worker's schedule calls engine_tick() every few minutes. For each label,
-- in the label's own time zone:
--   * each morning (from 6 AM): the Daily Manager's checks, the songs that
--     need a push from the loaded numbers, a launch plan and draft posts for
--     any release that has a date but no plan, and a short morning note;
--   * each Monday (from 7 AM): the weekly report.
-- It only adds tasks, drafts and notes. It never posts, sends or spends:
-- drafts wait for a person to approve them, like any other post.
--
-- Posts a person approved and scheduled go out at their time. The worker does
-- the posting with the access it keeps encrypted; the database hands it the
-- posts that are due (engine_claim_posts) and takes back what happened
-- (engine_post_result), retrying a failed post twice before marking it failed.
-- Only the worker can claim posts: it proves itself with a key made from its
-- own secret, registered for a label whenever one of the label's accounts is
-- connected. The pause and crisis switches stop it, as they stop posting.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Switch, runs and notes
-- -----------------------------------------------------------------------------
alter table public.org_controls
  add column engine_on boolean not null default true;

create or replace function public.set_engine_on(p_org uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_role(p_org, '{label_admin}') then
    raise exception 'Only a label admin can turn the engine on or off';
  end if;
  insert into public.org_controls (org_id, engine_on) values (p_org, p_on)
  on conflict (org_id) do update set engine_on = excluded.engine_on, updated_at = now();
end;
$$;

create table public.engine_runs (
  org_id   uuid not null references public.organizations (id) on delete cascade,
  job      text not null check (job in ('daily', 'weekly')),
  run_key  text not null check (char_length(run_key) between 1 and 40),
  result   jsonb not null default '{}'::jsonb,
  ran_at   timestamptz not null default now(),
  primary key (org_id, job, run_key)
);
comment on table public.engine_runs is 'Each time the engine did a label''s daily or weekly work, and what it added.';

create table public.engine_notes (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations (id) on delete cascade,
  kind       text not null check (kind in ('morning', 'weekly')),
  for_date   date not null,
  title      text not null check (char_length(title) between 1 and 200),
  lines      jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  unique (org_id, kind, for_date)
);
comment on table public.engine_notes is 'The morning note and the weekly report the engine writes for a label. lines: [{text, href}].';

alter table public.engine_runs enable row level security;
alter table public.engine_notes enable row level security;
create policy engine_runs_read on public.engine_runs for select to authenticated using (private.is_member(org_id));
create policy engine_notes_read on public.engine_notes for select to authenticated using (private.is_member(org_id));
revoke all on public.engine_runs, public.engine_notes from anon, authenticated;
grant select on public.engine_runs, public.engine_notes to authenticated;

create table private.engine_state (
  id         int primary key default 1 check (id = 1),
  last_tick  timestamptz
);
insert into private.engine_state (id) values (1);

-- Which worker may claim a label's posts: the hash of its key.
create table private.org_engine (
  org_id         uuid primary key references public.organizations (id) on delete cascade,
  key_hash       text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  registered_at  timestamptz not null default now()
);
revoke all on private.engine_state, private.org_engine from public, anon, authenticated;

-- Retries for posts.
alter table public.posts
  add column attempts int not null default 0 check (attempts >= 0),
  add column next_try_at timestamptz;

-- -----------------------------------------------------------------------------
-- 2. The work that used to need a person: checks and launch plans
-- -----------------------------------------------------------------------------
-- The morning checks for one label, whoever (or whatever) runs them.
create or replace function private.daily_checks_for(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_tz     text;
  v_today  date;
  v_added  integer := 0;
  v_task   uuid;
  r        record;
begin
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

create or replace function public.run_daily_checks(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_role(p_org, array['label_admin']::public.app_role[]) then
    raise exception 'Only a label admin can run the daily checks';
  end if;
  return private.daily_checks_for(p_org);
end;
$$;

-- The launch plan for one release, whoever runs it. Same as before.
create or replace function private.plan_launch_for(p_release uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_release  public.releases;
  v_tz       text;
  v_title    text;
  v_changed  int := 0;
  v_task     uuid;
  v_due      timestamptz;
  r          record;
begin
  select * into v_release from public.releases where id = p_release;
  if not found then
    return 0;
  end if;
  if v_release.release_date is null then
    raise exception 'Set the release date first. The plan is timed from it.';
  end if;
  select o.home_timezone into v_tz from public.organizations o where o.id = v_release.org_id;
  v_title := v_release.title || coalesce(' (' || v_release.version || ')', '');

  for r in select * from private.launch_template() t
           where not (v_release.release_type in ('compilation', 'riddim') and t.step in ('pitch', 'pitch_deadline'))
  loop
    v_due := ((v_release.release_date + r.offset_days)::timestamp + interval '12 hours') at time zone coalesce(v_tz, 'UTC');
    select s.task_id into v_task from public.launch_steps s where s.release_id = p_release and s.step = r.step;
    if not found then
      insert into public.tasks (org_id, artist_id, title, details, priority, due_at, source, created_by)
      values (v_release.org_id, v_release.artist_id, left(format(r.title, v_title), 200), r.details, r.priority, v_due,
              'rule', auth.uid())
      returning id into v_task;
      insert into public.launch_steps (org_id, release_id, step, task_id)
      values (v_release.org_id, p_release, r.step, v_task);
      v_changed := v_changed + 1;
    elsif v_task is not null then
      update public.tasks t
      set due_at = v_due
      where t.id = v_task and t.status not in ('done', 'cancelled') and t.due_at is distinct from v_due;
      if found then
        v_changed := v_changed + 1;
      end if;
    end if;
  end loop;
  return v_changed;
end;
$$;

create or replace function public.plan_launch(p_release uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_artist uuid;
begin
  select r.artist_id into v_artist from public.releases r where r.id = p_release;
  if not found or not private.can_manage_artist(v_artist) then
    raise exception 'Only a label admin or this artist''s manager can plan the launch';
  end if;
  return private.plan_launch_for(p_release);
end;
$$;

-- Draft posts for a release's key moments, at 7 PM the label's time. Drafts
-- only: nothing goes out until a person approves each one.
create or replace function private.draft_release_posts(p_release uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_release  public.releases;
  v_artist   text;
  v_tz       text;
  v_added    int := 0;
  r          record;
begin
  select * into v_release from public.releases where id = p_release;
  if not found or v_release.release_date is null then
    return 0;
  end if;
  if exists (select 1 from public.posts p where p.release_id = p_release) then
    return 0;  -- the label already has posts for it
  end if;
  select a.name into v_artist from public.artists a where a.id = v_release.artist_id;
  select o.home_timezone into v_tz from public.organizations o where o.id = v_release.org_id;
  for r in
    select * from (values
      (-7, 'Next week. “%s” by %s, %s. Link in bio to get it first.'),
      (-3, 'Three days. Here''s a first taste of “%s” by %s, out %s. Link in bio.'),
      (-1, 'Tomorrow. “%s” by %s drops %s. Save it now, link in bio.'),
      (0,  'Out now: “%s” by %s. Play it loud, link in bio. (%s)'),
      (2,  'Thank you for the love on “%s”. %s, out since %s. Keep sharing, link in bio.')
    ) as t(offset_days, caption)
  loop
    if v_release.release_date + r.offset_days >= (now() at time zone coalesce(v_tz, 'UTC'))::date then
      insert into public.posts (org_id, artist_id, release_id, caption, scheduled_at, status, created_by)
      values (v_release.org_id, v_release.artist_id, p_release,
              left(format(r.caption, v_release.title, coalesce(v_artist, ''), to_char(v_release.release_date, 'FMDay FMDD Mon')), 5000),
              ((v_release.release_date + r.offset_days)::timestamp + interval '19 hours') at time zone coalesce(v_tz, 'UTC'),
              'draft', null);
      v_added := v_added + 1;
    end if;
  end loop;
  return v_added;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Songs that need a push, from the loaded distributor numbers
-- -----------------------------------------------------------------------------
-- The month to judge: the newest full calendar month with numbers, stepping
-- back one if it looks only partly reported (under half the month before).
create or replace function private.judge_month(p_org uuid, p_today date) returns date
language plpgsql stable security definer set search_path = '' as $$
declare
  v_last   date;
  v_units  bigint;
  v_prev   bigint;
begin
  select max(month) into v_last from public.track_stats
  where org_id = p_org and month < date_trunc('month', p_today)::date;
  if v_last is null then
    return null;
  end if;
  select coalesce(sum(units), 0) into v_units from public.track_stats where org_id = p_org and month = v_last;
  select coalesce(sum(units), 0) into v_prev from public.track_stats where org_id = p_org and month = (v_last - interval '1 month')::date;
  if v_prev > 0 and v_units < v_prev / 2 then
    return (v_last - interval '1 month')::date;
  end if;
  return v_last;
end;
$$;

create or replace function private.push_findings(p_org uuid, p_today date)
returns table (check_key text, artist_id uuid, title text, details text, caption text, priority public.task_priority)
language sql stable security definer set search_path = '' as $$
  with m as (select private.judge_month(p_org, p_today) as last),
  song as (
    select s.isrc, max(s.recording_id::text)::uuid as recording_id, max(s.artist_id::text)::uuid as artist_id,
           sum(s.units) filter (where s.month = m.last) as now_units,
           coalesce(sum(s.units) filter (where s.month between (m.last - interval '3 months')::date and (m.last - interval '1 month')::date), 0) / 3.0 as before_units,
           m.last
    from public.track_stats s, m
    where s.org_id = p_org and s.isrc is not null and m.last is not null
      and s.month between (m.last - interval '3 months')::date and m.last
    group by s.isrc, m.last
  ),
  named as (
    select song.*, coalesce(r.title, song.isrc) as name, to_char(song.last, 'FMMonth') as month_name
    from song left join public.recordings r on r.id = song.recording_id
  ),
  country as (
    select s.isrc, s.country,
           sum(s.units) filter (where s.month = m.last) as now_units,
           coalesce(sum(s.units) filter (where s.month < m.last), 0) / 3.0 as before_units
    from public.track_stats s, m
    where s.org_id = p_org and s.isrc is not null and s.country is not null and m.last is not null
      and s.month between (m.last - interval '3 months')::date and m.last
    group by s.isrc, s.country
  )
  -- Growing: half again on its usual month, with real numbers.
  select 'grow:' || n.isrc || ':' || to_char(n.last, 'YYYY-MM'), n.artist_id,
         left(format('Push “%s”: it''s growing', n.name), 200),
         format('%s plays in %s against about %s a month before. Make more clips of the part people replay, and put a small ad behind the best one if you choose to.',
                n.now_units, n.month_name, round(n.before_units)),
         format('“%s” is moving. Thank you for every play and share. Link in bio.', n.name),
         'high'::public.task_priority
  from named n
  where n.now_units >= 200 and n.now_units >= 1.5 * n.before_units
  union all
  -- Slowing: under half its usual month.
  select 'slow:' || n.isrc || ':' || to_char(n.last, 'YYYY-MM'), n.artist_id,
         left(format('“%s” is slowing', n.name), 200),
         format('%s plays in %s against about %s a month before. A fresh clip, a remix or a playlist pitch can bring it back.',
                coalesce(n.now_units, 0), n.month_name, round(n.before_units)),
         null::text,
         'normal'::public.task_priority
  from named n
  where n.before_units >= 300 and coalesce(n.now_units, 0) < 0.5 * n.before_units
  union all
  -- Catching on somewhere new.
  select 'country:' || c.isrc || ':' || c.country || ':' || to_char(n.last, 'YYYY-MM'), n.artist_id,
         left(format('“%s” is catching on in %s', n.name, c.country), 200),
         format('%s plays from %s in %s, where it had almost none before. Post for that crowd, reach out to DJs and playlists there.',
                c.now_units, c.country, n.month_name),
         format('Big up everyone in %s playing “%s”. We see you. Link in bio.', c.country, n.name),
         'high'::public.task_priority
  from country c join named n on n.isrc = c.isrc
  where c.now_units >= 100 and c.before_units < 10
$$;

-- Turns up to three new findings into tasks, and a draft post for the good news.
create or replace function private.push_songs(p_org uuid, p_today date) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_tz     text;
  v_added  int := 0;
  v_task   uuid;
  r        record;
begin
  select o.home_timezone into v_tz from public.organizations o where o.id = p_org;
  for r in select * from private.push_findings(p_org, p_today) order by priority desc, check_key loop
    exit when v_added >= 3;
    insert into public.daily_checks (org_id, check_key) values (p_org, r.check_key) on conflict do nothing;
    if found then
      insert into public.tasks (org_id, artist_id, title, details, priority, due_at, source, created_by)
      values (p_org, r.artist_id, r.title, r.details, r.priority,
              ((p_today + 1)::timestamp + interval '12 hours') at time zone coalesce(v_tz, 'UTC'), 'agent', null)
      returning id into v_task;
      update public.daily_checks c set task_id = v_task where c.org_id = p_org and c.check_key = r.check_key;
      if r.caption is not null then
        insert into public.posts (org_id, artist_id, caption, scheduled_at, status, created_by)
        values (p_org, r.artist_id, left(r.caption, 5000),
                ((p_today + 1)::timestamp + interval '19 hours') at time zone coalesce(v_tz, 'UTC'), 'draft', null);
      end if;
      v_added := v_added + 1;
    end if;
  end loop;
  return v_added;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. The morning and the Monday
-- -----------------------------------------------------------------------------
create or replace function private.engine_daily(p_org uuid, p_today date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_tz        text;
  v_checks    int;
  v_pushes    int;
  v_plans     int := 0;
  v_drafts    int := 0;
  v_due       int;
  v_late      int;
  v_posts     int;
  v_failed    int;
  v_waiting   int;
  v_release   record;
  v_lines     jsonb := '[]'::jsonb;
  r           record;
begin
  select o.home_timezone into v_tz from public.organizations o where o.id = p_org;

  v_checks := private.daily_checks_for(p_org);
  v_pushes := private.push_songs(p_org, p_today);

  -- A release with a date in the next four months and no plan: make it, and draft its posts.
  for r in
    select rel.id from public.releases rel
    where rel.org_id = p_org and rel.release_date between p_today + 1 and p_today + 120
      and not exists (select 1 from public.launch_steps s where s.release_id = rel.id)
  loop
    perform private.plan_launch_for(r.id);
    insert into public.daily_checks (org_id, check_key) values (p_org, 'plan:' || r.id) on conflict do nothing;
    v_plans := v_plans + 1;
    v_drafts := v_drafts + private.draft_release_posts(r.id);
  end loop;

  -- The note.
  select count(*) into v_due from public.tasks t
  where t.org_id = p_org and t.status not in ('done', 'cancelled')
    and (t.due_at at time zone coalesce(v_tz, 'UTC'))::date = p_today;
  select count(*) into v_late from public.tasks t
  where t.org_id = p_org and t.status not in ('done', 'cancelled')
    and (t.due_at at time zone coalesce(v_tz, 'UTC'))::date < p_today;
  select count(*) into v_posts from public.posts p
  where p.org_id = p_org and p.status = 'approved' and (p.scheduled_at at time zone coalesce(v_tz, 'UTC'))::date = p_today;
  select count(*) into v_failed from public.posts p
  where p.org_id = p_org and p.status = 'failed' and p.updated_at > now() - interval '1 day';
  select count(*) into v_waiting from public.posts p
  where p.org_id = p_org and p.status = 'draft' and p.created_by is null and p.scheduled_at > now();
  select rel.title, rel.release_date - p_today as days into v_release from public.releases rel
  where rel.org_id = p_org and rel.release_date >= p_today order by rel.release_date limit 1;

  if v_release.title is not null then
    v_lines := v_lines || jsonb_build_object('text',
      case when v_release.days = 0 then format('“%s” is out today.', v_release.title)
           when v_release.days = 1 then format('“%s” is out tomorrow.', v_release.title)
           else format('“%s” is out in %s days.', v_release.title, v_release.days) end, 'href', '#/catalog');
  end if;
  v_lines := v_lines || jsonb_build_object('text',
    case when v_due = 0 then 'Nothing is due today.' when v_due = 1 then '1 task is due today.' else v_due || ' tasks are due today.' end,
    'href', '#/today');
  if v_late > 0 then
    v_lines := v_lines || jsonb_build_object('text', v_late || case when v_late = 1 then ' task is past its date.' else ' tasks are past their date.' end, 'href', '#/today');
  end if;
  if v_posts > 0 then
    v_lines := v_lines || jsonb_build_object('text', v_posts || case when v_posts = 1 then ' approved post goes out today.' else ' approved posts go out today.' end, 'href', '#/posts');
  end if;
  if v_failed > 0 then
    v_lines := v_lines || jsonb_build_object('text', v_failed || case when v_failed = 1 then ' post didn''t go out. Check it.' else ' posts didn''t go out. Check them.' end, 'href', '#/posts');
  end if;
  if v_waiting > 0 then
    v_lines := v_lines || jsonb_build_object('text', v_waiting || case when v_waiting = 1 then ' draft post is waiting for your OK.' else ' draft posts are waiting for your OK.' end, 'href', '#/posts');
  end if;
  if v_checks + v_pushes + v_plans > 0 then
    v_lines := v_lines || jsonb_build_object('text', format('I added %s to Today this morning.',
      case when v_checks + v_pushes + v_plans = 1 then '1 thing' else (v_checks + v_pushes + v_plans) || ' things' end), 'href', '#/today');
  end if;

  insert into public.engine_notes (org_id, kind, for_date, title, lines)
  values (p_org, 'morning', p_today, 'This morning', v_lines)
  on conflict (org_id, kind, for_date) do update set lines = excluded.lines, created_at = now();

  return jsonb_build_object('checks', v_checks, 'pushes', v_pushes, 'plans', v_plans, 'drafts', v_drafts);
end;
$$;

create or replace function private.engine_weekly(p_org uuid, p_monday date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_tz       text;
  v_from     timestamptz;
  v_to       timestamptz;
  v_done     int;
  v_posted   int;
  v_failed   int;
  v_fans     int;
  v_views    int;
  v_clicks   int;
  v_country  text;
  v_ahead    int;
  v_lines    jsonb := '[]'::jsonb;
begin
  select o.home_timezone into v_tz from public.organizations o where o.id = p_org;
  v_to := (p_monday::timestamp) at time zone coalesce(v_tz, 'UTC');
  v_from := v_to - interval '7 days';

  select count(*) into v_done from public.tasks where org_id = p_org and status = 'done' and completed_at >= v_from and completed_at < v_to;
  select count(*) into v_posted from public.posts where org_id = p_org and status = 'posted' and posted_at >= v_from and posted_at < v_to;
  select count(*) into v_failed from public.posts where org_id = p_org and status = 'failed' and updated_at >= v_from and updated_at < v_to;
  select count(*) into v_fans from public.fans where org_id = p_org and created_at >= v_from and created_at < v_to;
  select count(*) filter (where kind = 'view'), count(*) filter (where kind = 'click')
    into v_views, v_clicks
  from public.link_events where org_id = p_org and created_at >= v_from and created_at < v_to;
  select country into v_country from public.link_events
  where org_id = p_org and created_at >= v_from and created_at < v_to and country is not null
  group by country order by count(*) desc limit 1;
  select count(*) into v_ahead from public.tasks
  where org_id = p_org and status not in ('done', 'cancelled') and due_at >= v_to and due_at < v_to + interval '7 days';

  v_lines := v_lines
    || jsonb_build_object('text', format('%s tasks done, %s posts out%s.', v_done, v_posted,
         case when v_failed > 0 then format(', %s didn''t go out', v_failed) else '' end), 'href', '#/today')
    || jsonb_build_object('text', format('Smart links: %s views and %s clicks to listen%s.', v_views, v_clicks,
         case when v_country is not null then format(', most from %s', v_country) else '' end), 'href', '#/catalog')
    || jsonb_build_object('text', format('%s new fans joined your list.', v_fans), 'href', '#/fans')
    || jsonb_build_object('text', format('%s tasks are due this week.', v_ahead), 'href', '#/today');

  insert into public.engine_notes (org_id, kind, for_date, title, lines)
  values (p_org, 'weekly', p_monday, 'Your week', v_lines)
  on conflict (org_id, kind, for_date) do update set lines = excluded.lines, created_at = now();

  return jsonb_build_object('done', v_done, 'posted', v_posted, 'fans', v_fans, 'views', v_views, 'clicks', v_clicks);
end;
$$;

-- Called by the worker's schedule (signed out) every few minutes. It does each
-- label's work at most once a day (and once a week), so calling it more often
-- changes nothing. It answers with counts only.
create or replace function public.engine_tick() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_last    timestamptz;
  v_local   timestamp;
  v_today   date;
  v_monday  date;
  v_daily   int := 0;
  v_weekly  int := 0;
  v_result  jsonb;
  r         record;
begin
  select last_tick into v_last from private.engine_state where id = 1 for update;
  if v_last is not null and v_last > now() - interval '4 minutes' then
    return jsonb_build_object('skipped', true);
  end if;
  update private.engine_state set last_tick = now() where id = 1;

  for r in
    select o.id, o.home_timezone from public.organizations o
    left join public.org_controls c on c.org_id = o.id
    where coalesce(c.engine_on, true)
  loop
    begin
      v_local := now() at time zone coalesce(r.home_timezone, 'UTC');
      v_today := v_local::date;
      if extract(hour from v_local) >= 6 then
        insert into public.engine_runs (org_id, job, run_key) values (r.id, 'daily', v_today::text) on conflict do nothing;
        if found then
          v_result := private.engine_daily(r.id, v_today);
          update public.engine_runs set result = v_result where org_id = r.id and job = 'daily' and run_key = v_today::text;
          v_daily := v_daily + 1;
        end if;
      end if;
      if extract(isodow from v_local) = 1 and extract(hour from v_local) >= 7 then
        v_monday := v_today;
        insert into public.engine_runs (org_id, job, run_key) values (r.id, 'weekly', v_monday::text) on conflict do nothing;
        if found then
          v_result := private.engine_weekly(r.id, v_monday);
          update public.engine_runs set result = v_result where org_id = r.id and job = 'weekly' and run_key = v_monday::text;
          v_weekly := v_weekly + 1;
        end if;
      end if;
    exception when others then
      -- One label's problem never stops the others.
      raise warning 'engine: label % failed: %', r.id, sqlerrm;
    end;
  end loop;

  return jsonb_build_object('daily', v_daily, 'weekly', v_weekly);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Publishing approved posts
-- -----------------------------------------------------------------------------
create or replace function private.engine_orgs(p_key text) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select e.org_id from private.org_engine e
  where p_key is not null and char_length(p_key) between 32 and 200
    and e.key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex')
$$;

-- connect_finish now also registers the worker's key for the label.
drop function public.connect_finish(text, text, text, text, text, text, timestamptz, text);
create or replace function public.connect_finish(
  p_state text, p_platform text, p_external_id text, p_external_name text,
  p_token_enc text, p_refresh_enc text, p_expires_at timestamptz, p_scopes text,
  p_engine_hash text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_row private.connect_states;
  v_org uuid;
begin
  if p_state is null or char_length(p_state) > 200 or nullif(p_token_enc, '') is null then
    raise exception 'That sign-in can''t be finished';
  end if;
  select * into v_row from private.connect_states
  where state_hash = encode(sha256(convert_to(p_state, 'UTF8')), 'hex')
  for update;
  if not found or v_row.used_at is not null or v_row.created_at < now() - interval '15 minutes'
     or v_row.platform <> p_platform then
    raise exception 'That sign-in has expired. Start it again from the app.';
  end if;
  update private.connect_states set used_at = now() where state_hash = v_row.state_hash;

  update public.social_accounts
  set connection = 'connected', connected_at = now(),
      external_id = left(p_external_id, 200), external_name = left(p_external_name, 200)
  where id = v_row.account_id
  returning org_id into v_org;

  insert into private.account_tokens (account_id, org_id, platform, token_enc, refresh_enc, scopes, expires_at)
  values (v_row.account_id, v_org, v_row.platform, p_token_enc, p_refresh_enc, left(p_scopes, 2000), p_expires_at)
  on conflict (account_id) do update
    set token_enc = excluded.token_enc, refresh_enc = excluded.refresh_enc, scopes = excluded.scopes,
        expires_at = excluded.expires_at, updated_at = now();

  if p_engine_hash ~ '^[0-9a-f]{64}$' then
    insert into private.org_engine (org_id, key_hash) values (v_org, p_engine_hash)
    on conflict (org_id) do update set key_hash = excluded.key_hash, registered_at = now();
  end if;
  return v_row.account_id;
end;
$$;

-- The posts due now, with where each goes and the access to post there. They
-- move to "publishing" so no second run takes them. A run that died leaves
-- them there; after 15 minutes they're due again.
create or replace function public.engine_claim_posts(p_key text, p_limit int default 10) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_out  jsonb := '[]'::jsonb;
  r      record;
begin
  update public.posts p set status = 'approved'
  where p.status = 'publishing' and p.updated_at < now() - interval '15 minutes'
    and p.org_id in (select private.engine_orgs(p_key));

  for r in
    select p.* from public.posts p
    left join public.org_controls c on c.org_id = p.org_id
    where p.org_id in (select private.engine_orgs(p_key))
      and p.status = 'approved'
      and coalesce(p.next_try_at, p.scheduled_at) <= now()
      and not coalesce(c.posting_paused, false) and not coalesce(c.crisis_on, false)
    order by coalesce(p.next_try_at, p.scheduled_at)
    limit least(greatest(coalesce(p_limit, 10), 1), 25)
    for update of p skip locked
  loop
    update public.posts set status = 'publishing', attempts = attempts + 1 where id = r.id;
    v_out := v_out || jsonb_build_object(
      'id', r.id, 'org_id', r.org_id, 'caption', r.caption, 'media_url', r.media_url,
      'results', r.results, 'attempts', r.attempts + 1,
      'accounts', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', s.id, 'platform', s.platform, 'external_id', s.external_id,
          'token_enc', t.token_enc, 'refresh_enc', t.refresh_enc, 'expires_at', t.expires_at))
        from public.social_accounts s
        left join private.account_tokens t on t.account_id = s.id
        where s.id = any (r.account_ids) and s.org_id = r.org_id
      ), '[]'::jsonb));
  end loop;
  return v_out;
end;
$$;

-- What happened to a claimed post. p_results is per account: {"<account id>":
-- {"ok": true, "id": "..."} or {"ok": false, "error": "..."} or a step to
-- finish next time}. Ask to retry and it goes again later, twice at most.
create or replace function public.engine_post_result(p_key text, p_post uuid, p_results jsonb, p_ok boolean, p_retry boolean)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_post   public.posts;
  v_tz     text;
  v_status text;
begin
  select * into v_post from public.posts
  where id = p_post and org_id in (select private.engine_orgs(p_key)) and status = 'publishing'
  for update;
  if not found then
    raise exception 'That post isn''t being published';
  end if;

  if p_ok then
    v_status := 'posted';
  elsif p_retry and v_post.attempts < 3 then
    v_status := 'approved';
  else
    v_status := 'failed';
  end if;

  update public.posts
  set status = v_status,
      results = coalesce(results, '{}'::jsonb) || coalesce(p_results, '{}'::jsonb),
      posted_at = case when v_status = 'posted' then now() else posted_at end,
      next_try_at = case when v_status = 'approved' then now() + make_interval(mins => 10 * v_post.attempts) else null end
  where id = p_post;

  if v_status = 'failed' then
    select o.home_timezone into v_tz from public.organizations o where o.id = v_post.org_id;
    insert into public.tasks (org_id, artist_id, title, details, priority, due_at, source, created_by)
    values (v_post.org_id, v_post.artist_id,
            left(format('A post didn''t go out: “%s”', left(coalesce(nullif(v_post.caption, ''), 'post'), 60)), 200),
            'It was tried three times. Open it in Content to see what the platform said, then fix and approve it again.',
            'high', now(), 'agent', null);
  end if;
  return v_status;
end;
$$;

-- Fresh access after the worker renewed an expired one.
create or replace function public.engine_save_token(p_key text, p_account uuid, p_token_enc text, p_refresh_enc text, p_expires_at timestamptz)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if nullif(p_token_enc, '') is null or char_length(p_token_enc) > 8000 or char_length(coalesce(p_refresh_enc, '')) > 8000 then
    raise exception 'That access can''t be saved';
  end if;
  update private.account_tokens
  set token_enc = p_token_enc, refresh_enc = coalesce(p_refresh_enc, refresh_enc), expires_at = p_expires_at, updated_at = now()
  where account_id = p_account and org_id in (select private.engine_orgs(p_key));
  if not found then
    raise exception 'That account isn''t connected';
  end if;
end;
$$;

-- A label can see whether its posts can go out by themselves.
create or replace function public.engine_status(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not private.is_member(p_org) then null else jsonb_build_object(
    'on', coalesce((select c.engine_on from public.org_controls c where c.org_id = p_org), true),
    'publishing', exists (select 1 from private.org_engine e where e.org_id = p_org),
    'last_daily', (select max(ran_at) from public.engine_runs where org_id = p_org and job = 'daily'),
    'last_weekly', (select max(ran_at) from public.engine_runs where org_id = p_org and job = 'weekly')
  ) end
$$;

-- -----------------------------------------------------------------------------
-- 6. Who can run what
-- -----------------------------------------------------------------------------
revoke all on function private.daily_checks_for(uuid), private.plan_launch_for(uuid), private.draft_release_posts(uuid),
  private.judge_month(uuid, date), private.push_findings(uuid, date), private.push_songs(uuid, date),
  private.engine_daily(uuid, date), private.engine_weekly(uuid, date), private.engine_orgs(text)
  from public, anon, authenticated;

revoke all on function public.run_daily_checks(uuid), public.plan_launch(uuid), public.set_engine_on(uuid, boolean),
  public.engine_status(uuid) from public, anon;
grant execute on function public.run_daily_checks(uuid), public.plan_launch(uuid), public.set_engine_on(uuid, boolean),
  public.engine_status(uuid) to authenticated;

-- The worker calls these signed out. The tick only does each label's own
-- scheduled work; the posting ones need the worker's key.
revoke all on function public.engine_tick(), public.engine_claim_posts(text, int),
  public.engine_post_result(text, uuid, jsonb, boolean, boolean),
  public.engine_save_token(text, uuid, text, text, timestamptz),
  public.connect_finish(text, text, text, text, text, text, timestamptz, text, text) from public;
grant execute on function public.engine_tick(), public.engine_claim_posts(text, int),
  public.engine_post_result(text, uuid, jsonb, boolean, boolean),
  public.engine_save_token(text, uuid, text, text, timestamptz),
  public.connect_finish(text, text, text, text, text, text, timestamptz, text, text) to anon, authenticated;

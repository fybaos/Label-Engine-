-- =============================================================================
-- Fyba OS — Phase 3b: numbers from your distributor's reports
-- Symphonic earnings reports, loaded month by month: plays and earnings per
-- song, platform and country. Loading a report again replaces the months it
-- covers, so nothing is counted twice. Songs are matched to the catalog by
-- ISRC, and whoever can see an artist sees that artist's numbers.
-- =============================================================================

create table public.stat_imports (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete cascade,
  source       text not null default 'symphonic' check (source in ('symphonic')),
  file_name    text check (char_length(file_name) <= 200),
  periods      text[] not null default '{}' check (cardinality(periods) <= 600),
  first_month  date,
  last_month   date,
  row_count    int not null default 0,
  units        bigint not null default 0,
  revenue      numeric(16, 6) not null default 0,
  status       text not null default 'loading' check (status in ('loading', 'done')),
  imported_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  finished_at  timestamptz,
  unique (id, org_id)
);
comment on table public.stat_imports is 'Each distributor report loaded, and which reporting periods it covered.';

create table public.track_stats (
  id                bigint generated always as identity primary key,
  org_id            uuid not null,
  import_id         uuid not null,
  source            text not null default 'symphonic' check (source in ('symphonic')),
  reporting_period  text not null check (char_length(reporting_period) between 1 and 20),
  month             date not null check (extract(day from month) = 1),
  isrc              text check (isrc ~ '^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$'),
  recording_id      uuid,
  artist_id         uuid,
  platform          text not null check (char_length(platform) between 1 and 80),
  country           text check (country ~ '^[A-Z]{2}$'),
  delivery          text not null check (delivery in ('streaming', 'download', 'ugc', 'video', 'other')),
  units             bigint not null,
  revenue           numeric(16, 6) not null,
  foreign key (import_id, org_id) references public.stat_imports (id, org_id) on delete cascade,
  foreign key (recording_id, org_id) references public.recordings (id, org_id) on delete set null (recording_id),
  foreign key (artist_id, org_id) references public.artists (id, org_id) on delete set null (artist_id)
);
comment on table public.track_stats is 'Plays (units) and earnings (USD) per song, month, platform and country, as the distributor reported them. Voided lines count against plays.';
create index track_stats_org_month_idx on public.track_stats (org_id, month);
create index track_stats_isrc_idx on public.track_stats (org_id, isrc, month);
create index track_stats_artist_idx on public.track_stats (artist_id, month);
create index track_stats_import_idx on public.track_stats (import_id);
create index track_stats_period_idx on public.track_stats (org_id, source, reporting_period);

-- -----------------------------------------------------------------------------
-- Access: admins load reports; numbers follow the artist
-- -----------------------------------------------------------------------------
alter table public.stat_imports enable row level security;
alter table public.track_stats  enable row level security;

create policy stat_imports_select on public.stat_imports
  for select to authenticated
  using (private.has_role(org_id, '{label_admin,compliance_legal,artist_manager}'));

create policy track_stats_select on public.track_stats
  for select to authenticated
  using (
    case when artist_id is null then private.has_role(org_id, '{label_admin,compliance_legal}')
         else private.can_access_artist(artist_id) end
  );
create policy track_stats_insert on public.track_stats
  for insert to authenticated
  with check (
    private.has_role(org_id, '{label_admin}')
    and recording_id is null and artist_id is null
    and exists (select 1 from public.stat_imports i
                where i.id = track_stats.import_id and i.org_id = track_stats.org_id and i.status = 'loading')
  );

revoke all on public.stat_imports, public.track_stats from anon, authenticated;
grant select on public.stat_imports to authenticated;
grant select on public.track_stats to authenticated;
grant insert (org_id, import_id, source, reporting_period, month, isrc, platform, country, delivery, units, revenue)
  on public.track_stats to authenticated;

-- -----------------------------------------------------------------------------
-- Loading a report: start (clears the months it covers), insert rows, finish
-- -----------------------------------------------------------------------------
create or replace function public.start_stat_import(p_org uuid, p_file_name text, p_periods text[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not private.has_role(p_org, '{label_admin}') then
    raise exception 'Only a label admin can load reports';
  end if;
  if p_periods is null or cardinality(p_periods) = 0 then
    raise exception 'This report has no reporting periods in it.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('fyba_stats:' || p_org::text, 0));
  delete from public.track_stats s
  where s.org_id = p_org and s.source = 'symphonic' and s.reporting_period = any (p_periods);
  delete from public.stat_imports i
  where i.org_id = p_org
    and (i.status = 'loading' or not exists (select 1 from public.track_stats s where s.import_id = i.id));
  insert into public.stat_imports (org_id, source, file_name, periods)
  values (p_org, 'symphonic', left(p_file_name, 200), p_periods)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.finish_stat_import(p_import uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_import  public.stat_imports;
  v_result  jsonb;
begin
  select * into v_import from public.stat_imports where id = p_import;
  if not found or not private.has_role(v_import.org_id, '{label_admin}') then
    raise exception 'Only a label admin can load reports';
  end if;

  update public.track_stats s
  set recording_id = r.id, artist_id = r.artist_id
  from public.recordings r
  where s.import_id = p_import and r.org_id = s.org_id and r.isrc = s.isrc;

  update public.stat_imports i
  set status = 'done',
      finished_at = now(),
      row_count = t.n,
      units = t.units,
      revenue = t.revenue,
      first_month = t.first_month,
      last_month = t.last_month
  from (
    select count(*)::int as n, coalesce(sum(units), 0) as units, coalesce(sum(revenue), 0) as revenue,
           min(month) as first_month, max(month) as last_month
    from public.track_stats where import_id = p_import
  ) t
  where i.id = p_import;

  select jsonb_build_object(
    'rows', count(*),
    'units', coalesce(sum(units), 0),
    'revenue', round(coalesce(sum(revenue), 0), 2),
    'matched_rows', count(*) filter (where recording_id is not null),
    'unmatched_songs', count(distinct isrc) filter (where recording_id is null and isrc is not null))
  into v_result
  from public.track_stats where import_id = p_import;
  return v_result;
end;
$$;

-- Matches stats to songs added to the catalog after their report was loaded.
create or replace function public.match_stats(p_org uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_count int;
begin
  if not private.has_role(p_org, '{label_admin}') then
    raise exception 'Only a label admin can do that';
  end if;
  update public.track_stats s
  set recording_id = r.id, artist_id = r.artist_id
  from public.recordings r
  where s.org_id = p_org and s.recording_id is null and r.org_id = s.org_id and r.isrc = s.isrc;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- -----------------------------------------------------------------------------
-- Reading numbers: runs with the caller's rights, so each person's totals
-- only include the artists they can see.
-- -----------------------------------------------------------------------------
create or replace function public.stats_overview(p_org uuid, p_from date default null) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with s as (
    select * from public.track_stats t
    where t.org_id = p_org and (p_from is null or t.month >= p_from)
  ),
  song_month as (
    select isrc, month, sum(units) as units, sum(revenue) as revenue
    from s where isrc is not null group by isrc, month
  ),
  songs as (
    select sm.isrc,
           sum(sm.units) as units,
           round(sum(sm.revenue), 2) as revenue,
           jsonb_object_agg(to_char(sm.month, 'YYYY-MM'), sm.units) as series
    from song_month sm group by sm.isrc
  ),
  song_info as (
    select distinct on (s.isrc) s.isrc, s.recording_id, s.artist_id
    from s where s.isrc is not null
    order by s.isrc, s.recording_id nulls last
  )
  select jsonb_build_object(
    'months', coalesce((
      select jsonb_agg(jsonb_build_object('month', to_char(m.month, 'YYYY-MM'), 'units', m.units, 'revenue', m.revenue) order by m.month)
      from (select month, sum(units) as units, round(sum(revenue), 2) as revenue from s group by month) m), '[]'::jsonb),
    'songs', coalesce((
      select jsonb_agg(jsonb_build_object('isrc', g.isrc, 'recording_id', i.recording_id, 'artist_id', i.artist_id,
                                          'units', g.units, 'revenue', g.revenue, 'series', g.series)
                       order by g.units desc)
      from songs g left join song_info i on i.isrc = g.isrc), '[]'::jsonb),
    'platforms', coalesce((
      select jsonb_agg(jsonb_build_object('platform', p.platform, 'units', p.units, 'revenue', p.revenue) order by p.units desc)
      from (select platform, sum(units) as units, round(sum(revenue), 2) as revenue from s group by platform) p), '[]'::jsonb),
    'countries', coalesce((
      select jsonb_agg(jsonb_build_object('country', c.country, 'units', c.units, 'revenue', c.revenue) order by c.units desc)
      from (select country, sum(units) as units, round(sum(revenue), 2) as revenue from s where country is not null group by country) c), '[]'::jsonb),
    'unmatched', (select count(distinct isrc) from s where isrc is not null and recording_id is null),
    'latest_report', (select to_char(max(to_date(reporting_period, 'MON-YY')), 'YYYY-MM') from s where reporting_period ~ '^[A-Z]{3}-[0-9]{2}$')
  )
$$;

-- For one month: each song's plays per country against its average over the
-- three months before. Only pairs with some volume come back.
create or replace function public.stats_song_countries(p_org uuid, p_month date) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('isrc', x.isrc, 'country', x.country, 'last', x.last_units, 'before', x.prev_avg)
                            order by x.last_units desc nulls last), '[]'::jsonb)
  from (
    select t.isrc, t.country,
           coalesce(sum(t.units) filter (where t.month = p_month), 0) as last_units,
           round(coalesce(sum(t.units) filter (where t.month < p_month), 0) / 3.0, 1) as prev_avg
    from public.track_stats t
    where t.org_id = p_org and t.isrc is not null and t.country is not null
      and t.month between (p_month - interval '3 months')::date and p_month
    group by t.isrc, t.country
  ) x
  where x.last_units >= 50 or x.prev_avg >= 50
$$;

revoke execute on function
  public.start_stat_import(uuid, text, text[]),
  public.finish_stat_import(uuid),
  public.match_stats(uuid),
  public.stats_overview(uuid, date),
  public.stats_song_countries(uuid, date)
from public, anon, authenticated;
grant execute on function
  public.start_stat_import(uuid, text, text[]),
  public.finish_stat_import(uuid),
  public.match_stats(uuid),
  public.stats_overview(uuid, date),
  public.stats_song_countries(uuid, date)
to authenticated;

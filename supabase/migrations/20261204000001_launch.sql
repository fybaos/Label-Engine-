-- =============================================================================
-- Fyba OS — Phase 3a: the launch kit
-- Each release gets a plan timed from its release date (tasks on Today), a
-- Spotify editorial pitch with the 7-day line enforced, and a public smart
-- link: artwork and date before release, every platform after, with views,
-- clicks and fan sign-ups counted by country.
--
-- The smart link page is drawn by the Cloudflare worker (apps/web/worker).
-- Signed-out visitors reach it through three functions only: read a live
-- link, record a view or click, and join the artist's mailing list.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Release additions: artwork and the smart link
-- -----------------------------------------------------------------------------
alter table public.releases
  add column artwork_path        text check (char_length(artwork_path) <= 300),
  add column artwork_small_path  text check (char_length(artwork_small_path) <= 300),
  add column link_slug           text check (link_slug ~ '^[a-z0-9][a-z0-9-]{2,62}$'),
  add column link_live           boolean not null default false,
  add column link_note           text check (char_length(link_note) <= 280);

comment on column public.releases.artwork_path is 'Web-size artwork (1200 px) in the artwork bucket, under <release id>/.';
comment on column public.releases.artwork_small_path is '600 px artwork for link previews in WhatsApp, Instagram and X.';
comment on column public.releases.link_slug is 'The smart link address: /l/<slug>. Unique across every label.';
comment on column public.releases.link_live is 'The smart link only answers while this is on.';

create unique index releases_link_slug_key on public.releases (link_slug) where link_slug is not null;

create or replace function private.release_artwork_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.artwork_path is not null and split_part(new.artwork_path, '/', 1) <> new.id::text then
    raise exception 'That artwork belongs to a different release' using errcode = 'check_violation';
  end if;
  if new.artwork_small_path is not null and split_part(new.artwork_small_path, '/', 1) <> new.id::text then
    raise exception 'That artwork belongs to a different release' using errcode = 'check_violation';
  end if;
  if new.link_live and new.link_slug is null then
    raise exception 'Choose the link address before putting it live' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger releases_artwork_guard before insert or update of artwork_path, artwork_small_path, link_slug, link_live
  on public.releases for each row execute function private.release_artwork_guard();

grant insert (artwork_path, artwork_small_path, link_slug, link_live, link_note) on public.releases to authenticated;
grant update (artwork_path, artwork_small_path, link_slug, link_live, link_note) on public.releases to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Tables
-- -----------------------------------------------------------------------------
create table public.release_links (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  release_id  uuid not null,
  platform    text not null check (platform in (
                'spotify', 'apple_music', 'youtube_music', 'youtube', 'amazon_music', 'deezer', 'tidal',
                'audiomack', 'boomplay', 'soundcloud', 'bandcamp', 'anghami', 'pandora', 'itunes', 'other')),
  url         text not null check (char_length(url) <= 2000 and url ~ '^https://[^[:space:]]+$'),
  label       text check (char_length(label) <= 40),
  position    int not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  foreign key (release_id, org_id) references public.releases (id, org_id) on delete cascade
);
comment on table public.release_links is 'Where to listen: one link per platform (several "other" allowed).';
create unique index release_links_one_per_platform on public.release_links (release_id, platform) where platform <> 'other';
create index release_links_release_idx on public.release_links (release_id, position);

create table public.link_events (
  id          bigint generated always as identity primary key,
  org_id      uuid not null,
  release_id  uuid not null,
  kind        text not null check (kind in ('view', 'click', 'signup')),
  platform    text check (char_length(platform) <= 30),
  country     text check (country ~ '^[A-Z]{2}$'),
  city        text check (char_length(city) <= 80),
  referrer    text check (char_length(referrer) <= 200),
  visitor     text check (char_length(visitor) <= 64),
  created_at  timestamptz not null default now(),
  foreign key (release_id, org_id) references public.releases (id, org_id) on delete cascade
);
comment on table public.link_events is 'Smart link views, clicks out to each platform, and sign-ups. Not in the change history: it is high-volume and holds no decisions.';
create index link_events_release_idx on public.link_events (release_id, created_at);
create index link_events_visitor_idx on public.link_events (release_id, visitor, created_at);

create table public.fans (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organizations (id) on delete cascade,
  artist_id          uuid not null,
  email              text not null check (char_length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  name               text check (char_length(name) <= 120),
  country            text check (country ~ '^[A-Z]{2}$'),
  source_release_id  uuid references public.releases (id) on delete set null,
  consent_text       text not null check (char_length(consent_text) <= 500),
  consented_at       timestamptz not null default now(),
  confirmed_at       timestamptz,
  unsubscribed_at    timestamptz,
  created_at         timestamptz not null default now(),
  foreign key (artist_id, org_id) references public.artists (id, org_id) on delete cascade,
  unique (artist_id, email)
);
comment on table public.fans is 'People who asked for email about an artist''s music, with the words they agreed to. Kept out of the change history so a fan can be deleted completely.';
create index fans_org_idx on public.fans (org_id);

create table public.pitches (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  release_id    uuid not null,
  recording_id  uuid,
  platform      text not null default 'spotify' check (platform in ('spotify')),
  status        text not null default 'draft' check (status in ('draft', 'submitted', 'skipped')),
  genres        text[] not null default '{}' check (cardinality(genres) <= 3),
  moods         text[] not null default '{}' check (cardinality(moods) <= 3),
  styles        text[] not null default '{}' check (cardinality(styles) <= 3),
  instruments   text[] not null default '{}' check (cardinality(instruments) <= 8),
  language      text check (char_length(language) <= 40),
  hometown      text check (char_length(hometown) <= 80),
  description   text check (char_length(description) <= 500),
  notes         text check (char_length(notes) <= 2000),
  submitted_on  date,
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (release_id, platform),
  foreign key (release_id, org_id) references public.releases (id, org_id) on delete cascade,
  foreign key (recording_id, org_id) references public.recordings (id, org_id) on delete set null (recording_id)
);
comment on table public.pitches is 'The editorial pitch for a release: one song, drafted here, pasted into Spotify for Artists at least 7 days before release.';

create table public.launch_steps (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  release_id  uuid not null,
  step        text not null check (step in ('deliver', 'smart_link', 'pitch', 'clips', 'dj_pack', 'pitch_deadline',
                                            'tease', 'blast', 'release_day', 'first_48h', 'week_one')),
  task_id     uuid references public.tasks (id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (release_id, step),
  foreign key (release_id, org_id) references public.releases (id, org_id) on delete cascade
);
comment on table public.launch_steps is 'Which launch-plan steps a release already has, and the Today task each one became.';

-- -----------------------------------------------------------------------------
-- 3. Triggers
-- -----------------------------------------------------------------------------
-- A pitch is marked submitted on a real day, no later than 7 days before release.
create or replace function private.pitch_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_release_date  date;
  v_type          public.release_type;
begin
  if new.recording_id is not null and not exists (
    select 1 from public.release_tracks t where t.release_id = new.release_id and t.recording_id = new.recording_id
  ) then
    raise exception 'Pick a song that''s on this release' using errcode = 'check_violation';
  end if;
  if new.status = 'submitted' and (tg_op = 'INSERT' or old.status is distinct from 'submitted') then
    select r.release_date, r.release_type into v_release_date, v_type from public.releases r where r.id = new.release_id;
    if v_type in ('compilation', 'riddim') then
      raise exception 'Spotify doesn''t take editorial pitches for compilations' using errcode = 'check_violation';
    end if;
    new.submitted_on := coalesce(new.submitted_on, current_date);
    if v_release_date is not null and new.submitted_on > v_release_date - 7 then
      raise exception 'Spotify only takes pitches at least 7 days before release. The last day for this one was %.',
        to_char(v_release_date - 7, 'FMDD Mon YYYY') using errcode = 'check_violation';
    end if;
  end if;
  if new.status <> 'submitted' then
    new.submitted_on := null;
  end if;
  return new;
end;
$$;

create trigger pitches_guard before insert or update on public.pitches
  for each row execute function private.pitch_guard();
create trigger pitches_touch before update on public.pitches
  for each row execute function private.touch_updated_at();
create trigger release_links_touch before update on public.release_links
  for each row execute function private.touch_updated_at();

create trigger release_links_audit after insert or update or delete on public.release_links
  for each row execute function private.audit_row();
create trigger pitches_audit after insert or update or delete on public.pitches
  for each row execute function private.audit_row();
create trigger launch_steps_audit after insert or update or delete on public.launch_steps
  for each row execute function private.audit_row();

-- -----------------------------------------------------------------------------
-- 4. Row-level security
-- Release links, pitches and launch steps follow the release's artist: whoever
-- sees the artist sees them; admins and that artist's manager change them.
-- Numbers follow the same rule. Fans' emails are for admins and the manager.
-- -----------------------------------------------------------------------------
alter table public.release_links enable row level security;
alter table public.link_events   enable row level security;
alter table public.fans          enable row level security;
alter table public.pitches       enable row level security;
alter table public.launch_steps  enable row level security;

create policy release_links_select on public.release_links
  for select to authenticated using (private.can_access_artist(private.release_artist(release_id)));
create policy release_links_insert on public.release_links
  for insert to authenticated with check (private.can_manage_artist(private.release_artist(release_id)));
create policy release_links_update on public.release_links
  for update to authenticated
  using (private.can_manage_artist(private.release_artist(release_id)))
  with check (private.can_manage_artist(private.release_artist(release_id)));
create policy release_links_delete on public.release_links
  for delete to authenticated using (private.can_manage_artist(private.release_artist(release_id)));

create policy link_events_select on public.link_events
  for select to authenticated using (private.can_access_artist(private.release_artist(release_id)));

create policy fans_select on public.fans
  for select to authenticated using (private.can_manage_artist(artist_id));
create policy fans_update on public.fans
  for update to authenticated using (private.can_manage_artist(artist_id)) with check (private.can_manage_artist(artist_id));
create policy fans_delete on public.fans
  for delete to authenticated using (private.can_manage_artist(artist_id));

create policy pitches_select on public.pitches
  for select to authenticated using (private.can_access_artist(private.release_artist(release_id)));
create policy pitches_insert on public.pitches
  for insert to authenticated
  with check (private.can_manage_artist(private.release_artist(release_id)) and created_by = (select auth.uid()));
create policy pitches_update on public.pitches
  for update to authenticated
  using (private.can_manage_artist(private.release_artist(release_id)))
  with check (private.can_manage_artist(private.release_artist(release_id)));
create policy pitches_delete on public.pitches
  for delete to authenticated using (private.can_manage_artist(private.release_artist(release_id)));

create policy launch_steps_select on public.launch_steps
  for select to authenticated using (private.can_access_artist(private.release_artist(release_id)));

-- -----------------------------------------------------------------------------
-- 5. Grants
-- -----------------------------------------------------------------------------
revoke all on public.release_links, public.link_events, public.fans, public.pitches, public.launch_steps
  from anon, authenticated;

grant select, delete on public.release_links to authenticated;
grant insert (org_id, release_id, platform, url, label, position) on public.release_links to authenticated;
grant update (platform, url, label, position) on public.release_links to authenticated;

grant select on public.link_events to authenticated;

grant select, delete on public.fans to authenticated;
grant update (name, unsubscribed_at) on public.fans to authenticated;

grant select, delete on public.pitches to authenticated;
grant insert (org_id, release_id, recording_id, platform, status, genres, moods, styles, instruments, language,
              hometown, description, notes, submitted_on)
  on public.pitches to authenticated;
grant update (recording_id, status, genres, moods, styles, instruments, language, hometown, description, notes, submitted_on)
  on public.pitches to authenticated;

grant select on public.launch_steps to authenticated;

-- -----------------------------------------------------------------------------
-- 6. The launch plan
-- Steps are counted in days from release day. Compilations and riddims skip
-- the Spotify pitch, which Spotify doesn't take for them.
-- -----------------------------------------------------------------------------
create or replace function private.launch_template()
returns table (step text, offset_days int, title text, details text, priority public.task_priority)
language sql immutable set search_path = '' as $$
  values
    ('deliver', -28, 'Deliver “%s” to Symphonic',
     'Final master (WAV), artwork (3000 x 3000 JPG), credits, ISRCs and the release date. Four weeks out leaves time for the Spotify pitch and for DSP pitching.',
     'high'::public.task_priority),
    ('smart_link', -21, 'Put the smart link for “%s” live',
     'Artwork, release date and a sign-up for fans. Put it in your bio and WhatsApp status.', 'normal'),
    ('pitch', -21, 'Pitch “%s” to Spotify editorial',
     'The draft is on the release''s launch page. Paste it into Spotify for Artists, under Upcoming. Spotify''s last day for it is a week before release.',
     'high'),
    ('clips', -14, 'Pick the hooks for “%s” clips',
     'Mark the 15 to 30 second moments for vertical clips and teasers.', 'normal'),
    ('dj_pack', -10, 'Send the DJ pack for “%s”',
     'Clean and dirty versions, instrumental and acapella to DJs, selectors and sound systems.', 'normal'),
    ('pitch_deadline', -7, 'Last day to pitch “%s” to Spotify',
     'After today Spotify won''t take an editorial pitch for this release.', 'urgent'),
    ('tease', -3, 'Post the first teaser for “%s”',
     'A clip with the smart link in your bio. Pin it.', 'normal'),
    ('blast', -1, 'Line up release-day messages for “%s”',
     'Your fan email list, WhatsApp status and broadcast lists, and story reminders.', 'normal'),
    ('release_day', 0, 'Release day: share “%s” everywhere',
     'The smart link in every post, story and status. Thank the first listeners.', 'high'),
    ('first_48h', 2, 'Check the first 48 hours of “%s”',
     'Plays, link clicks and where they came from. Near zero? Check for dead links and messages that never went out.', 'normal'),
    ('week_one', 7, 'Week-one review for “%s”',
     'Which songs, platforms and countries moved, and what to push next.', 'normal')
$$;

-- Puts the release's launch plan on Today. Run it again after moving the
-- release date: open tasks move with it, finished ones stay finished.
create or replace function public.plan_launch(p_release uuid) returns int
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
  if not found or not private.can_manage_artist(v_release.artist_id) then
    raise exception 'Only a label admin or this artist''s manager can plan the launch';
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

-- -----------------------------------------------------------------------------
-- 7. The public smart link (no sign-in)
-- -----------------------------------------------------------------------------
create or replace function public.smart_link(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'slug', r.link_slug,
    'title', r.title,
    'version', r.version,
    'type', r.release_type,
    'release_date', r.release_date,
    'released', r.release_date is not null and r.release_date <= (now() at time zone o.home_timezone)::date,
    'artwork_path', r.artwork_path,
    'artwork_small_path', r.artwork_small_path,
    'note', r.link_note,
    'artist', a.name,
    'label', coalesce(nullif(trim(r.label_name), ''), o.name),
    'links', coalesce((
      select jsonb_agg(jsonb_build_object('platform', l.platform, 'url', l.url, 'label', l.label)
                       order by l.position, l.created_at)
      from public.release_links l where l.release_id = r.id), '[]'::jsonb))
  from public.releases r
  join public.artists a on a.id = r.artist_id
  join public.organizations o on o.id = r.org_id
  where r.link_slug = lower(trim(p_slug)) and r.link_live
$$;

-- Records a view, a click out to a platform, or a sign-up. Bad input is
-- dropped quietly, and the same visitor doing the same thing within 30
-- minutes counts once.
create or replace function public.record_link_event(
  p_slug text, p_kind text, p_platform text default null, p_country text default null,
  p_city text default null, p_referrer text default null, p_visitor text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_release   public.releases;
  v_platform  text := nullif(left(trim(coalesce(p_platform, '')), 30), '');
  v_country   text := upper(nullif(trim(coalesce(p_country, '')), ''));
  v_visitor   text := nullif(left(trim(coalesce(p_visitor, '')), 64), '');
begin
  if p_kind not in ('view', 'click', 'signup') then
    return;
  end if;
  select * into v_release from public.releases where link_slug = lower(trim(p_slug)) and link_live;
  if not found then
    return;
  end if;
  if v_country !~ '^[A-Z]{2}$' or v_country in ('XX', 'T1') then
    v_country := null;
  end if;
  if v_visitor is not null and exists (
    select 1 from public.link_events e
    where e.release_id = v_release.id and e.visitor = v_visitor and e.kind = p_kind
      and e.platform is not distinct from v_platform and e.created_at > now() - interval '30 minutes'
  ) then
    return;
  end if;
  insert into public.link_events (org_id, release_id, kind, platform, country, city, referrer, visitor)
  values (v_release.org_id, v_release.id, p_kind, v_platform, v_country,
          nullif(left(trim(coalesce(p_city, '')), 80), ''), nullif(left(trim(coalesce(p_referrer, '')), 200), ''), v_visitor);
end;
$$;

-- A fan asks for email about the artist's music. Joining again refreshes
-- their consent and brings them back if they had unsubscribed.
create or replace function public.join_list(
  p_slug text, p_email text, p_name text default null, p_country text default null, p_visitor text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_release  public.releases;
  v_artist   text;
  v_email    text := lower(trim(coalesce(p_email, '')));
  v_country  text := upper(nullif(trim(coalesce(p_country, '')), ''));
  v_consent  text;
begin
  select * into v_release from public.releases where link_slug = lower(trim(p_slug)) and link_live;
  if not found then
    raise exception 'This link isn''t live.';
  end if;
  if char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'That email address doesn''t look right.';
  end if;
  if v_country !~ '^[A-Z]{2}$' or v_country in ('XX', 'T1') then
    v_country := null;
  end if;
  select a.name into v_artist from public.artists a where a.id = v_release.artist_id;
  v_consent := format('Email me about new music from %s. I can unsubscribe at any time.', v_artist);
  insert into public.fans (org_id, artist_id, email, name, country, source_release_id, consent_text)
  values (v_release.org_id, v_release.artist_id, v_email, nullif(left(trim(coalesce(p_name, '')), 120), ''),
          v_country, v_release.id, v_consent)
  on conflict (artist_id, email) do update
    set consent_text = excluded.consent_text,
        consented_at = now(),
        unsubscribed_at = null,
        name = coalesce(excluded.name, public.fans.name),
        country = coalesce(excluded.country, public.fans.country);
  perform public.record_link_event(p_slug, 'signup', null, v_country, null, null, p_visitor);
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. Artwork bucket: public by path, written by whoever manages the release
-- -----------------------------------------------------------------------------
create or replace function private.can_write_artwork(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.releases r
    where r.id::text = split_part(p_name, '/', 1)
      and private.can_manage_artist(r.artist_id)
  )
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('artwork', 'artwork', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy artwork_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'artwork' and private.can_write_artwork(name));
create policy artwork_select on storage.objects
  for select to authenticated
  using (bucket_id = 'artwork' and private.can_write_artwork(name));
create policy artwork_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'artwork' and private.can_write_artwork(name));

-- -----------------------------------------------------------------------------
-- 9. Function privileges
-- -----------------------------------------------------------------------------
revoke execute on all functions in schema private from public;
grant execute on function private.can_write_artwork(text) to authenticated, service_role;

revoke execute on function
  public.plan_launch(uuid),
  public.smart_link(text),
  public.record_link_event(text, text, text, text, text, text, text),
  public.join_list(text, text, text, text, text)
from public, anon, authenticated;

grant execute on function public.plan_launch(uuid) to authenticated;

-- The smart link works signed in or not.
grant execute on function
  public.smart_link(text),
  public.record_link_event(text, text, text, text, text, text, text),
  public.join_list(text, text, text, text, text)
to anon, authenticated;

-- =============================================================================
-- Fyba OS — Phase 1: catalog, credits and registrations
-- Releases, recordings (tracks), works (songs/compositions), songwriter splits,
-- credits, the people and companies behind them, and registrations with
-- societies (BMI, Songtrust, The MLC, SoundExchange, JACAP, JAMMS, PPL ...).
--
-- Access follows the artist: whoever can see an artist sees its catalog;
-- admins and that artist's manager edit it. Compliance reads everything.
-- Codes are normalized on the way in (spaces, dashes, dots removed,
-- upper-cased) and then checked against their real formats.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Types
-- -----------------------------------------------------------------------------
create type public.release_type as enum ('single', 'ep', 'album', 'riddim', 'compilation');
create type public.release_status as enum ('planning', 'in_progress', 'submitted', 'live', 'taken_down');
create type public.writer_role as enum ('composer_lyricist', 'composer', 'lyricist', 'arranger');
create type public.credit_role as enum (
  'featured_artist', 'producer', 'co_producer', 'recording_engineer',
  'mixing_engineer', 'mastering_engineer', 'vocalist', 'musician'
);
create type public.registration_status as enum ('not_started', 'prepared', 'submitted', 'accepted', 'needs_attention');

-- Societies and admins Fyba OS knows how to track.
create or replace function private.is_society(p text) returns boolean
language sql immutable set search_path = '' as $$
  select p in ('BMI', 'ASCAP', 'SESAC', 'Songtrust', 'MLC', 'SoundExchange',
               'JACAP', 'JAMMS', 'PPL', 'PRS', 'SOCAN', 'Other')
$$;

-- "US-ABC-26-00001 " -> "USABC2600001"; empty -> null.
create or replace function private.normalize_code(p text) returns text
language sql immutable set search_path = '' as $$
  select nullif(upper(regexp_replace(coalesce(p, ''), '[[:space:].\-]', '', 'g')), '')
$$;

-- -----------------------------------------------------------------------------
-- 2. Tables
-- -----------------------------------------------------------------------------

-- People and companies who write, produce, publish or perform: not app users.
create table public.parties (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations (id) on delete cascade,
  name            text not null check (char_length(name) between 1 and 160),
  kind            text not null default 'person' check (kind in ('person', 'company')),
  legal_name      text check (char_length(legal_name) <= 160),
  email           text check (char_length(email) <= 254),
  country         text check (country ~ '^[A-Z]{2}$'),
  pro             text check (private.is_society(pro)),
  ipi             text check (ipi ~ '^[0-9]{9,11}$'),
  isni            text check (isni ~ '^[0-9]{15}[0-9X]$'),
  publisher_name  text check (char_length(publisher_name) <= 160),
  publisher_ipi   text check (publisher_ipi ~ '^[0-9]{9,11}$'),
  notes           text check (char_length(notes) <= 2000),
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (id, org_id)
);
create index parties_org_idx on public.parties (org_id, name);

create table public.releases (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations (id) on delete cascade,
  artist_id       uuid not null,
  title           text not null check (char_length(title) between 1 and 200),
  version         text check (char_length(version) <= 100),
  release_type    public.release_type not null default 'single',
  status          public.release_status not null default 'planning',
  release_date    date,
  upc             text check (upc ~ '^[0-9]{12,14}$'),
  catalog_number  text check (char_length(catalog_number) <= 40),
  distributor     text check (char_length(distributor) <= 80),
  label_name      text check (char_length(label_name) <= 120),
  genre           text check (char_length(genre) <= 60),
  p_line          text check (char_length(p_line) <= 200),
  c_line          text check (char_length(c_line) <= 200),
  notes           text check (char_length(notes) <= 4000),
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (artist_id, org_id) references public.artists (id, org_id) on delete restrict,
  unique (id, org_id)
);
create unique index releases_org_upc_key on public.releases (org_id, upc) where upc is not null;
create index releases_artist_idx on public.releases (artist_id);

create table public.works (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  artist_id   uuid,
  title       text not null check (char_length(title) between 1 and 200),
  iswc        text check (iswc ~ '^T[0-9]{10}$'),
  notes       text check (char_length(notes) <= 4000),
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  foreign key (artist_id, org_id) references public.artists (id, org_id) on delete set null (artist_id),
  unique (id, org_id)
);
create unique index works_org_iswc_key on public.works (org_id, iswc) where iswc is not null;
create index works_artist_idx on public.works (artist_id);

create table public.recordings (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organizations (id) on delete cascade,
  artist_id         uuid not null,
  work_id           uuid,
  title             text not null check (char_length(title) between 1 and 200),
  version           text check (char_length(version) <= 100),
  isrc              text check (isrc ~ '^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$'),
  duration_seconds  integer check (duration_seconds between 1 and 7200),
  explicit          boolean not null default false,
  bpm               numeric(5, 1) check (bpm between 20 and 300),
  musical_key       text check (char_length(musical_key) <= 12),
  notes             text check (char_length(notes) <= 4000),
  created_by        uuid default auth.uid() references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  foreign key (artist_id, org_id) references public.artists (id, org_id) on delete restrict,
  foreign key (work_id, org_id) references public.works (id, org_id) on delete set null (work_id),
  unique (id, org_id)
);
create unique index recordings_org_isrc_key on public.recordings (org_id, isrc) where isrc is not null;
create index recordings_artist_idx on public.recordings (artist_id);
create index recordings_work_idx on public.recordings (work_id);

create table public.release_tracks (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  release_id    uuid not null,
  recording_id  uuid not null,
  disc_number   integer not null default 1 check (disc_number between 1 and 20),
  track_number  integer not null check (track_number between 1 and 500),
  created_at    timestamptz not null default now(),
  unique (release_id, recording_id),
  unique (release_id, disc_number, track_number),
  foreign key (release_id, org_id) references public.releases (id, org_id) on delete cascade,
  foreign key (recording_id, org_id) references public.recordings (id, org_id) on delete cascade
);
create index release_tracks_recording_idx on public.release_tracks (recording_id);

create table public.work_writers (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null,
  work_id             uuid not null,
  party_id            uuid not null,
  role                public.writer_role not null default 'composer_lyricist',
  share               numeric(5, 2) not null check (share > 0 and share <= 100),
  publisher_party_id  uuid,
  created_at          timestamptz not null default now(),
  unique (work_id, party_id, role),
  foreign key (work_id, org_id) references public.works (id, org_id) on delete cascade,
  foreign key (party_id, org_id) references public.parties (id, org_id) on delete restrict,
  foreign key (publisher_party_id, org_id) references public.parties (id, org_id) on delete set null (publisher_party_id)
);
create index work_writers_party_idx on public.work_writers (party_id);

create table public.credits (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  recording_id  uuid not null,
  party_id      uuid not null,
  role          public.credit_role not null,
  detail        text check (char_length(detail) <= 80),
  created_at    timestamptz not null default now(),
  unique (recording_id, party_id, role),
  foreign key (recording_id, org_id) references public.recordings (id, org_id) on delete cascade,
  foreign key (party_id, org_id) references public.parties (id, org_id) on delete restrict
);
create index credits_party_idx on public.credits (party_id);

create table public.registrations (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  work_id       uuid,
  recording_id  uuid,
  society       text not null check (private.is_society(society)),
  status        public.registration_status not null default 'not_started',
  reference     text check (char_length(reference) <= 80),
  submitted_on  date,
  confirmed_on  date,
  lod_on_file   boolean not null default false,
  notes         text check (char_length(notes) <= 2000),
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (num_nonnulls(work_id, recording_id) = 1),
  foreign key (work_id, org_id) references public.works (id, org_id) on delete cascade,
  foreign key (recording_id, org_id) references public.recordings (id, org_id) on delete cascade
);
create unique index registrations_work_society_key on public.registrations (work_id, society) where work_id is not null;
create unique index registrations_recording_society_key on public.registrations (recording_id, society) where recording_id is not null;

-- -----------------------------------------------------------------------------
-- 3. Access helpers: catalog access follows the artist
-- -----------------------------------------------------------------------------
create or replace function private.can_access_work(p_work uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.works w
    where w.id = p_work
      and (
        (w.artist_id is null and private.has_role(w.org_id, '{label_admin,artist_manager,compliance_legal}'))
        or (w.artist_id is not null and private.can_access_artist(w.artist_id))
      )
  )
$$;

create or replace function private.can_manage_work(p_work uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.works w
    where w.id = p_work
      and (
        (w.artist_id is null and private.has_role(w.org_id, '{label_admin}'))
        or (w.artist_id is not null and private.can_manage_artist(w.artist_id))
      )
  )
$$;

create or replace function private.recording_artist(p_recording uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select r.artist_id from public.recordings r where r.id = p_recording
$$;

create or replace function private.release_artist(p_release uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select r.artist_id from public.releases r where r.id = p_release
$$;

-- -----------------------------------------------------------------------------
-- 4. Triggers: normalize codes, keep splits at or under 100%
-- -----------------------------------------------------------------------------
create or replace function private.normalize_catalog_codes() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'releases' then
    new.upc := private.normalize_code(new.upc);
  elsif tg_table_name = 'recordings' then
    new.isrc := private.normalize_code(new.isrc);
  elsif tg_table_name = 'works' then
    new.iswc := private.normalize_code(new.iswc);
  elsif tg_table_name = 'parties' then
    new.ipi := private.normalize_code(new.ipi);
    new.isni := private.normalize_code(new.isni);
    new.publisher_ipi := private.normalize_code(new.publisher_ipi);
    new.email := nullif(lower(trim(coalesce(new.email, ''))), '');
  end if;
  return new;
end;
$$;

create or replace function private.check_split_total() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_total numeric;
begin
  select coalesce(sum(w.share), 0) into v_total
  from public.work_writers w where w.work_id = new.work_id;
  if v_total > 100 then
    raise exception using
      errcode = 'check_violation',
      message = format('Songwriter shares on this song add up to %s%%. They can''t go over 100%%.', trim_scale(v_total));
  end if;
  return null;
end;
$$;

create trigger parties_codes before insert or update on public.parties
  for each row execute function private.normalize_catalog_codes();
create trigger releases_codes before insert or update of upc on public.releases
  for each row execute function private.normalize_catalog_codes();
create trigger recordings_codes before insert or update of isrc on public.recordings
  for each row execute function private.normalize_catalog_codes();
create trigger works_codes before insert or update of iswc on public.works
  for each row execute function private.normalize_catalog_codes();

create trigger parties_touch before update on public.parties
  for each row execute function private.touch_updated_at();
create trigger releases_touch before update on public.releases
  for each row execute function private.touch_updated_at();
create trigger works_touch before update on public.works
  for each row execute function private.touch_updated_at();
create trigger recordings_touch before update on public.recordings
  for each row execute function private.touch_updated_at();
create trigger registrations_touch before update on public.registrations
  for each row execute function private.touch_updated_at();

create trigger work_writers_total after insert or update on public.work_writers
  for each row execute function private.check_split_total();

create trigger parties_audit after insert or update or delete on public.parties
  for each row execute function private.audit_row();
create trigger releases_audit after insert or update or delete on public.releases
  for each row execute function private.audit_row();
create trigger works_audit after insert or update or delete on public.works
  for each row execute function private.audit_row();
create trigger recordings_audit after insert or update or delete on public.recordings
  for each row execute function private.audit_row();
create trigger release_tracks_audit after insert or update or delete on public.release_tracks
  for each row execute function private.audit_row();
create trigger work_writers_audit after insert or update or delete on public.work_writers
  for each row execute function private.audit_row();
create trigger credits_audit after insert or update or delete on public.credits
  for each row execute function private.audit_row();
create trigger registrations_audit after insert or update or delete on public.registrations
  for each row execute function private.audit_row();

-- -----------------------------------------------------------------------------
-- 5. Row-level security
-- -----------------------------------------------------------------------------
alter table public.parties        enable row level security;
alter table public.releases       enable row level security;
alter table public.works          enable row level security;
alter table public.recordings     enable row level security;
alter table public.release_tracks enable row level security;
alter table public.work_writers   enable row level security;
alter table public.credits        enable row level security;
alter table public.registrations  enable row level security;

-- parties: everyone on the label but street team can look people up;
-- admins and managers keep the list.
create policy parties_select on public.parties
  for select to authenticated
  using (private.has_role(org_id, '{label_admin,artist_manager,signed_artist,collaborator,compliance_legal}'));
create policy parties_insert on public.parties
  for insert to authenticated
  with check (private.has_role(org_id, '{label_admin,artist_manager}') and created_by = (select auth.uid()));
create policy parties_update on public.parties
  for update to authenticated
  using (private.has_role(org_id, '{label_admin,artist_manager}'))
  with check (private.has_role(org_id, '{label_admin,artist_manager}'));
create policy parties_delete on public.parties
  for delete to authenticated using (private.has_role(org_id, '{label_admin}'));

-- releases
create policy releases_select on public.releases
  for select to authenticated using (private.can_access_artist(artist_id));
create policy releases_insert on public.releases
  for insert to authenticated
  with check (private.can_manage_artist(artist_id) and created_by = (select auth.uid()));
create policy releases_update on public.releases
  for update to authenticated
  using (private.can_manage_artist(artist_id))
  with check (private.can_manage_artist(artist_id));
create policy releases_delete on public.releases
  for delete to authenticated using (private.can_manage_artist(artist_id));

-- works
create policy works_select on public.works
  for select to authenticated
  using (
    (artist_id is null and private.has_role(org_id, '{label_admin,artist_manager,compliance_legal}'))
    or (artist_id is not null and private.can_access_artist(artist_id))
  );
create policy works_insert on public.works
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (
      (artist_id is null and private.has_role(org_id, '{label_admin}'))
      or (artist_id is not null and private.can_manage_artist(artist_id))
    )
  );
create policy works_update on public.works
  for update to authenticated
  using (private.can_manage_work(id))
  with check (
    (artist_id is null and private.has_role(org_id, '{label_admin}'))
    or (artist_id is not null and private.can_manage_artist(artist_id))
  );
create policy works_delete on public.works
  for delete to authenticated using (private.can_manage_work(id));

-- recordings
create policy recordings_select on public.recordings
  for select to authenticated using (private.can_access_artist(artist_id));
create policy recordings_insert on public.recordings
  for insert to authenticated
  with check (
    private.can_manage_artist(artist_id)
    and created_by = (select auth.uid())
    and (work_id is null or private.can_access_work(work_id))
  );
create policy recordings_update on public.recordings
  for update to authenticated
  using (private.can_manage_artist(artist_id))
  with check (private.can_manage_artist(artist_id) and (work_id is null or private.can_access_work(work_id)));
create policy recordings_delete on public.recordings
  for delete to authenticated using (private.can_manage_artist(artist_id));

-- release_tracks: the release's manager places tracks they can see.
create policy release_tracks_select on public.release_tracks
  for select to authenticated
  using (private.can_access_artist(private.release_artist(release_id)));
create policy release_tracks_insert on public.release_tracks
  for insert to authenticated
  with check (
    private.can_manage_artist(private.release_artist(release_id))
    and private.can_access_artist(private.recording_artist(recording_id))
  );
create policy release_tracks_update on public.release_tracks
  for update to authenticated
  using (private.can_manage_artist(private.release_artist(release_id)))
  with check (private.can_manage_artist(private.release_artist(release_id)));
create policy release_tracks_delete on public.release_tracks
  for delete to authenticated
  using (private.can_manage_artist(private.release_artist(release_id)));

-- work_writers (splits): written through save_work_writers()
create policy work_writers_select on public.work_writers
  for select to authenticated using (private.can_access_work(work_id));
create policy work_writers_insert on public.work_writers
  for insert to authenticated with check (private.can_manage_work(work_id));
create policy work_writers_delete on public.work_writers
  for delete to authenticated using (private.can_manage_work(work_id));

-- credits
create policy credits_select on public.credits
  for select to authenticated using (private.can_access_artist(private.recording_artist(recording_id)));
create policy credits_insert on public.credits
  for insert to authenticated with check (private.can_manage_artist(private.recording_artist(recording_id)));
create policy credits_update on public.credits
  for update to authenticated
  using (private.can_manage_artist(private.recording_artist(recording_id)))
  with check (private.can_manage_artist(private.recording_artist(recording_id)));
create policy credits_delete on public.credits
  for delete to authenticated using (private.can_manage_artist(private.recording_artist(recording_id)));

-- registrations: follow the song or recording they belong to.
create policy registrations_select on public.registrations
  for select to authenticated
  using (
    (work_id is not null and private.can_access_work(work_id))
    or (recording_id is not null and private.can_access_artist(private.recording_artist(recording_id)))
  );
create policy registrations_insert on public.registrations
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (
      (work_id is not null and private.can_manage_work(work_id))
      or (recording_id is not null and private.can_manage_artist(private.recording_artist(recording_id)))
    )
  );
create policy registrations_update on public.registrations
  for update to authenticated
  using (
    (work_id is not null and private.can_manage_work(work_id))
    or (recording_id is not null and private.can_manage_artist(private.recording_artist(recording_id)))
  )
  with check (
    (work_id is not null and private.can_manage_work(work_id))
    or (recording_id is not null and private.can_manage_artist(private.recording_artist(recording_id)))
  );
create policy registrations_delete on public.registrations
  for delete to authenticated
  using (
    (work_id is not null and private.can_manage_work(work_id))
    or (recording_id is not null and private.can_manage_artist(private.recording_artist(recording_id)))
  );

-- -----------------------------------------------------------------------------
-- 6. Grants: nothing for anon; named columns for authenticated
-- -----------------------------------------------------------------------------
revoke all on public.parties, public.releases, public.works, public.recordings, public.release_tracks,
              public.work_writers, public.credits, public.registrations
  from anon, authenticated;

grant select, delete on public.parties to authenticated;
grant insert (org_id, name, kind, legal_name, email, country, pro, ipi, isni, publisher_name, publisher_ipi, notes)
  on public.parties to authenticated;
grant update (name, kind, legal_name, email, country, pro, ipi, isni, publisher_name, publisher_ipi, notes)
  on public.parties to authenticated;

grant select, delete on public.releases to authenticated;
grant insert (org_id, artist_id, title, version, release_type, status, release_date, upc, catalog_number,
              distributor, label_name, genre, p_line, c_line, notes)
  on public.releases to authenticated;
grant update (title, version, release_type, status, release_date, upc, catalog_number,
              distributor, label_name, genre, p_line, c_line, notes)
  on public.releases to authenticated;

grant select, delete on public.works to authenticated;
grant insert (org_id, artist_id, title, iswc, notes) on public.works to authenticated;
grant update (artist_id, title, iswc, notes) on public.works to authenticated;

grant select, delete on public.recordings to authenticated;
grant insert (org_id, artist_id, work_id, title, version, isrc, duration_seconds, explicit, bpm, musical_key, notes)
  on public.recordings to authenticated;
grant update (work_id, title, version, isrc, duration_seconds, explicit, bpm, musical_key, notes)
  on public.recordings to authenticated;

grant select, delete on public.release_tracks to authenticated;
grant insert (org_id, release_id, recording_id, disc_number, track_number) on public.release_tracks to authenticated;
grant update (disc_number, track_number) on public.release_tracks to authenticated;

grant select, delete on public.work_writers to authenticated;
grant insert (org_id, work_id, party_id, role, share, publisher_party_id) on public.work_writers to authenticated;

grant select, delete on public.credits to authenticated;
grant insert (org_id, recording_id, party_id, role, detail) on public.credits to authenticated;
grant update (role, detail) on public.credits to authenticated;

grant select, delete on public.registrations to authenticated;
grant insert (org_id, work_id, recording_id, society, status, reference, submitted_on, confirmed_on, lod_on_file, notes)
  on public.registrations to authenticated;
grant update (status, reference, submitted_on, confirmed_on, lod_on_file, notes)
  on public.registrations to authenticated;

-- -----------------------------------------------------------------------------
-- 7. RPC: replace a song's writers and splits in one go
-- Runs with the caller's rights, so the policies above still decide.
-- -----------------------------------------------------------------------------
create or replace function public.save_work_writers(p_work uuid, p_writers jsonb)
returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_org uuid;
begin
  if not private.can_manage_work(p_work) then
    raise exception 'You can''t change the writers on this song';
  end if;
  if jsonb_typeof(coalesce(p_writers, '[]'::jsonb)) <> 'array' then
    raise exception 'Writers must be a list';
  end if;
  select w.org_id into v_org from public.works w where w.id = p_work;

  delete from public.work_writers ww where ww.work_id = p_work;

  insert into public.work_writers (org_id, work_id, party_id, role, share, publisher_party_id)
  select v_org, p_work, x.party_id, coalesce(x.role, 'composer_lyricist'), x.share, x.publisher_party_id
  from jsonb_to_recordset(coalesce(p_writers, '[]'::jsonb))
    as x(party_id uuid, role public.writer_role, share numeric, publisher_party_id uuid);
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. Function privileges
-- -----------------------------------------------------------------------------
revoke execute on all functions in schema private from public;
grant execute on function
  private.can_access_work(uuid),
  private.can_manage_work(uuid),
  private.recording_artist(uuid),
  private.release_artist(uuid),
  private.is_society(text)
to authenticated, service_role;

revoke execute on function public.save_work_writers(uuid, jsonb) from public, anon;
grant execute on function public.save_work_writers(uuid, jsonb) to authenticated;

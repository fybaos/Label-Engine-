-- =============================================================================
-- Fyba OS — Phase 8: industry network and radio
-- Contacts (DJs, radio, press, promoters, playlist curators), captured by hand
-- or by a QR code at an event; DJ packs and promos, each recipient getting
-- their own watermarked copy and their own download link; and a record of
-- every download.
--
-- Rules:
--   * Label admins and artist managers run the network; compliance reads it.
--   * A QR sign-up needs the person's consent, and the text they agreed to is
--     kept. An event's QR link works only while the event is open.
--   * Each copy carries a watermark code. The code never appears on the
--     recipient's page, so a leak can be traced back to whose copy it was.
-- =============================================================================

create or replace function private.can_run_network(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_role(p_org, '{label_admin,artist_manager}')
$$;

create or replace function private.can_see_network(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_role(p_org, '{label_admin,artist_manager,compliance_legal}')
$$;

-- -----------------------------------------------------------------------------
-- 1. Events (for QR capture) and contacts
-- -----------------------------------------------------------------------------
create table public.network_events (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations (id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 160),
  happens_on    date,
  place         text check (char_length(place) <= 160),
  capture_token uuid not null default gen_random_uuid() unique,
  open          boolean not null default true,
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  unique (id, org_id)
);
comment on table public.network_events is 'An event where people scan a QR code to leave their details.';

create table public.contacts (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations (id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 120),
  kind          text not null default 'dj'
                  check (kind in ('dj', 'radio', 'press', 'promoter', 'playlist', 'label', 'artist', 'other')),
  outlet        text check (char_length(outlet) <= 160),
  city          text check (char_length(city) <= 120),
  country       text check (country ~ '^[A-Z]{2}$'),
  email         text check (char_length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  phone         text check (char_length(phone) <= 40),
  instagram     text check (instagram ~ '^[A-Za-z0-9._]{1,30}$'),
  notes         text check (char_length(notes) <= 2000),
  source        text not null default 'manual' check (source in ('manual', 'qr')),
  event_id      uuid,
  consent_text  text check (char_length(consent_text) <= 300),
  consented_at  timestamptz,
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (event_id, org_id) references public.network_events (id, org_id) on delete set null (event_id),
  unique (id, org_id),
  check (source = 'manual' or consented_at is not null)
);
comment on table public.contacts is 'People in the industry: DJs, radio, press, promoters, curators.';
create index contacts_org_idx on public.contacts (org_id, name);
create unique index contacts_email_idx on public.contacts (org_id, lower(email)) where email is not null;

-- -----------------------------------------------------------------------------
-- 2. Packs, copies and downloads
-- -----------------------------------------------------------------------------
create table public.packs (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  release_id  uuid,
  title       text not null check (char_length(title) between 1 and 160),
  kind        text not null default 'dj_pack' check (kind in ('dj_pack', 'radio', 'promo', 'acapella')),
  note        text check (char_length(note) <= 1000),
  storage_key uuid not null default gen_random_uuid() unique,
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  foreign key (release_id, org_id) references public.releases (id, org_id) on delete set null (release_id),
  unique (id, org_id)
);
comment on table public.packs is 'A DJ pack, radio service or promo: a few tracks sent to chosen contacts.';

create table public.pack_tracks (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null,
  pack_id           uuid not null,
  title             text not null check (char_length(title) between 1 and 160),
  position          int not null default 1 check (position between 1 and 100),
  duration_seconds  numeric(8, 2) check (duration_seconds > 0),
  file_sha256       text check (file_sha256 ~ '^[0-9a-f]{64}$'),
  created_at        timestamptz not null default now(),
  foreign key (pack_id, org_id) references public.packs (id, org_id) on delete cascade,
  unique (id, org_id)
);
comment on column public.pack_tracks.file_sha256 is 'Fingerprint of the original file, so the same file is used when tracing a leak.';

create table public.pack_sends (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null,
  pack_id            uuid not null,
  contact_id         uuid not null,
  token              uuid not null default gen_random_uuid() unique,
  mark_code          text not null check (mark_code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  sent_at            timestamptz not null default now(),
  revoked_at         timestamptz,
  opens              int not null default 0,
  downloads          int not null default 0,
  first_download_at  timestamptz,
  last_download_at   timestamptz,
  created_by         uuid default auth.uid() references auth.users (id) on delete set null,
  foreign key (pack_id, org_id) references public.packs (id, org_id) on delete cascade,
  foreign key (contact_id, org_id) references public.contacts (id, org_id) on delete restrict,
  unique (pack_id, contact_id),
  unique (org_id, mark_code),
  unique (id, org_id)
);
comment on table public.pack_sends is 'One recipient''s copy of a pack: their link, their watermark code and what they downloaded.';

create table public.pack_files (
  id        uuid primary key default gen_random_uuid(),
  org_id    uuid not null,
  send_id   uuid not null,
  track_id  uuid not null,
  path      text not null check (char_length(path) <= 300),
  foreign key (send_id, org_id) references public.pack_sends (id, org_id) on delete cascade,
  foreign key (track_id, org_id) references public.pack_tracks (id, org_id) on delete cascade,
  unique (send_id, track_id)
);

create table public.pack_downloads (
  id        bigint generated always as identity primary key,
  org_id    uuid not null,
  send_id   uuid not null,
  track_id  uuid,
  at        timestamptz not null default now(),
  foreign key (send_id, org_id) references public.pack_sends (id, org_id) on delete cascade
);
create index pack_downloads_send_idx on public.pack_downloads (send_id, at);

-- -----------------------------------------------------------------------------
-- 3. Triggers
-- -----------------------------------------------------------------------------
create or replace function private.contact_prepare() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.country := upper(nullif(trim(coalesce(new.country, '')), ''));
  new.email := lower(nullif(trim(coalesce(new.email, '')), ''));
  new.instagram := nullif(ltrim(trim(coalesce(new.instagram, '')), '@'), '');
  return new;
end;
$$;

create trigger contacts_prepare before insert or update on public.contacts
  for each row execute function private.contact_prepare();
create trigger contacts_touch before update on public.contacts
  for each row execute function private.touch_updated_at();
create trigger contacts_audit after insert or update or delete on public.contacts
  for each row execute function private.audit_row();
create trigger network_events_audit after insert or update or delete on public.network_events
  for each row execute function private.audit_row();
create trigger packs_audit after insert or update or delete on public.packs
  for each row execute function private.audit_row();
create trigger pack_sends_audit after insert or delete on public.pack_sends
  for each row execute function private.audit_row();

-- -----------------------------------------------------------------------------
-- 4. Row-level security
-- -----------------------------------------------------------------------------
alter table public.network_events enable row level security;
alter table public.contacts       enable row level security;
alter table public.packs          enable row level security;
alter table public.pack_tracks    enable row level security;
alter table public.pack_sends     enable row level security;
alter table public.pack_files     enable row level security;
alter table public.pack_downloads enable row level security;

create policy network_events_select on public.network_events for select to authenticated using (private.can_see_network(org_id));
create policy network_events_write on public.network_events for all to authenticated
  using (private.can_run_network(org_id)) with check (private.can_run_network(org_id));
create policy contacts_select on public.contacts for select to authenticated using (private.can_see_network(org_id));
create policy contacts_write on public.contacts for all to authenticated
  using (private.can_run_network(org_id)) with check (private.can_run_network(org_id));
create policy packs_select on public.packs for select to authenticated using (private.can_see_network(org_id));
create policy packs_write on public.packs for all to authenticated
  using (private.can_run_network(org_id)) with check (private.can_run_network(org_id));
create policy pack_tracks_select on public.pack_tracks for select to authenticated using (private.can_see_network(org_id));
create policy pack_tracks_write on public.pack_tracks for all to authenticated
  using (private.can_run_network(org_id)) with check (private.can_run_network(org_id));
create policy pack_sends_select on public.pack_sends for select to authenticated using (private.can_see_network(org_id));
create policy pack_sends_write on public.pack_sends for all to authenticated
  using (private.can_run_network(org_id)) with check (private.can_run_network(org_id));
create policy pack_files_select on public.pack_files for select to authenticated using (private.can_see_network(org_id));
create policy pack_files_write on public.pack_files for all to authenticated
  using (private.can_run_network(org_id)) with check (private.can_run_network(org_id));
create policy pack_downloads_select on public.pack_downloads for select to authenticated using (private.can_see_network(org_id));

revoke all on public.network_events, public.contacts, public.packs, public.pack_tracks, public.pack_sends,
  public.pack_files, public.pack_downloads from anon, authenticated;

grant select, delete on public.network_events to authenticated;
grant insert (org_id, name, happens_on, place) on public.network_events to authenticated;
grant update (name, happens_on, place, open) on public.network_events to authenticated;

grant select, delete on public.contacts to authenticated;
grant insert (org_id, name, kind, outlet, city, country, email, phone, instagram, notes) on public.contacts to authenticated;
grant update (name, kind, outlet, city, country, email, phone, instagram, notes) on public.contacts to authenticated;

grant select, delete on public.packs to authenticated;
grant insert (org_id, release_id, title, kind, note) on public.packs to authenticated;
grant update (title, kind, note, release_id) on public.packs to authenticated;

grant select, delete on public.pack_tracks to authenticated;
grant insert (org_id, pack_id, title, position, duration_seconds, file_sha256) on public.pack_tracks to authenticated;
grant update (title, position) on public.pack_tracks to authenticated;

grant select on public.pack_sends to authenticated;
grant insert (org_id, pack_id, contact_id, mark_code) on public.pack_sends to authenticated;
grant update (revoked_at) on public.pack_sends to authenticated;
grant delete on public.pack_sends to authenticated;

grant select, delete on public.pack_files to authenticated;
grant insert (org_id, send_id, track_id, path) on public.pack_files to authenticated;

grant select on public.pack_downloads to authenticated;

-- -----------------------------------------------------------------------------
-- 5. The public side: QR sign-up and the recipient's download page
-- -----------------------------------------------------------------------------
create or replace function public.event_card(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('event', e.name, 'label', o.name, 'place', e.place, 'happens_on', e.happens_on)
  from public.network_events e join public.organizations o on o.id = e.org_id
  where e.capture_token = p_token and e.open
$$;

create or replace function public.event_sign_up(
  p_token uuid, p_name text, p_kind text, p_outlet text, p_email text, p_phone text, p_instagram text, p_consent boolean
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_event   public.network_events;
  v_label   text;
  v_name    text := nullif(trim(coalesce(p_name, '')), '');
  v_email   text := lower(nullif(trim(coalesce(p_email, '')), ''));
  v_consent text;
begin
  select * into v_event from public.network_events where capture_token = p_token and open;
  if not found then
    raise exception 'This sign-up is closed.';
  end if;
  if v_name is null then
    raise exception 'Add your name.';
  end if;
  if v_email is null and nullif(trim(coalesce(p_phone, '')), '') is null and nullif(trim(coalesce(p_instagram, '')), '') is null then
    raise exception 'Leave an email, a phone number or an Instagram handle.';
  end if;
  if not coalesce(p_consent, false) then
    raise exception 'Tick the box so we can stay in touch.';
  end if;
  if coalesce(p_kind, '') not in ('dj', 'radio', 'press', 'promoter', 'playlist', 'label', 'artist', 'other') then
    p_kind := 'other';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('fyba_event:' || v_event.id::text, 0));
  if (select count(*) from public.contacts c where c.event_id = v_event.id) >= 2000 then
    raise exception 'This sign-up is full.';
  end if;
  select o.name into v_label from public.organizations o where o.id = v_event.org_id;
  v_consent := format('%s can contact me about music and send me promos. I can ask them to stop at any time.', v_label);
  if v_email is not null and exists (select 1 from public.contacts c where c.org_id = v_event.org_id and lower(c.email) = v_email) then
    update public.contacts set consent_text = v_consent, consented_at = now()
    where org_id = v_event.org_id and lower(email) = v_email;
    return;
  end if;
  insert into public.contacts (org_id, name, kind, outlet, email, phone, instagram, source, event_id, consent_text, consented_at, created_by)
  values (v_event.org_id, left(v_name, 120), p_kind, left(nullif(trim(coalesce(p_outlet, '')), ''), 160), v_email,
          left(nullif(trim(coalesce(p_phone, '')), ''), 40),
          nullif(left(regexp_replace(ltrim(trim(coalesce(p_instagram, '')), '@'), '[^A-Za-z0-9._]', '', 'g'), 30), ''),
          'qr', v_event.id, v_consent, now(), null);
end;
$$;

-- The recipient's page: their pack, their files. Counts the open.
create or replace function public.pack_open(p_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_send  public.pack_sends;
  v_pack  public.packs;
  v_label text;
  v_name  text;
begin
  select * into v_send from public.pack_sends where token = p_token;
  if not found or v_send.revoked_at is not null then
    return null;
  end if;
  select * into v_pack from public.packs where id = v_send.pack_id;
  select o.name into v_label from public.organizations o where o.id = v_send.org_id;
  select c.name into v_name from public.contacts c where c.id = v_send.contact_id;
  update public.pack_sends set opens = opens + 1 where id = v_send.id;
  return jsonb_build_object(
    'label', v_label,
    'title', v_pack.title,
    'kind', v_pack.kind,
    'note', v_pack.note,
    'for', v_name,
    'tracks', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'path', f.path) order by t.position, t.title), '[]'::jsonb)
               from public.pack_tracks t join public.pack_files f on f.track_id = t.id and f.send_id = v_send.id));
end;
$$;

create or replace function public.pack_download(p_token uuid, p_track uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_send  public.pack_sends;
  v_path  text;
begin
  select * into v_send from public.pack_sends where token = p_token;
  if not found or v_send.revoked_at is not null then
    raise exception 'This link was turned off.';
  end if;
  select f.path into v_path from public.pack_files f where f.send_id = v_send.id and f.track_id = p_track;
  if v_path is null then
    raise exception 'That file isn''t in this pack.';
  end if;
  insert into public.pack_downloads (org_id, send_id, track_id) values (v_send.org_id, v_send.id, p_track);
  update public.pack_sends
  set downloads = downloads + 1, first_download_at = coalesce(first_download_at, now()), last_download_at = now()
  where id = v_send.id;
  return v_path;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Packs bucket: watermarked copies, public by unguessable path
-- Paths are <pack storage_key>/<random>/<file>.mp3.
-- -----------------------------------------------------------------------------
create or replace function private.can_write_pack(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.packs p
    where p.storage_key::text = split_part(p_name, '/', 1) and private.can_run_network(p.org_id)
  )
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('packs', 'packs', true, 52428800, array['audio/mpeg', 'audio/wav'])
on conflict (id) do nothing;

create policy packs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'packs' and private.can_write_pack(name));
create policy packs_select on storage.objects for select to authenticated
  using (bucket_id = 'packs' and private.can_write_pack(name));
create policy packs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'packs' and private.can_write_pack(name));

-- -----------------------------------------------------------------------------
-- 7. Function privileges
-- -----------------------------------------------------------------------------
revoke execute on function
  private.can_run_network(uuid), private.can_see_network(uuid), private.can_write_pack(text), private.contact_prepare()
from public;
grant execute on function private.can_run_network(uuid), private.can_see_network(uuid), private.can_write_pack(text)
  to authenticated, service_role;

revoke execute on function
  public.event_card(uuid),
  public.event_sign_up(uuid, text, text, text, text, text, text, boolean),
  public.pack_open(uuid),
  public.pack_download(uuid, uuid)
from public, anon, authenticated;
grant execute on function
  public.event_card(uuid),
  public.event_sign_up(uuid, text, text, text, text, text, text, boolean),
  public.pack_open(uuid),
  public.pack_download(uuid, uuid)
to anon, authenticated;

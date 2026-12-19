-- =============================================================================
-- Fyba OS — Phase 10: protection and crisis
-- Takedown cases with an evidence log nobody can change, and a crisis switch
-- that freezes everything going out while the label deals with a problem.
--
-- Rules:
--   * Evidence is append-only and hash-chained per case: each item's hash
--     covers the one before, so a removed or edited item shows.
--   * Evidence files sit in a private bucket. Only people who can see the
--     case can read them.
--   * The crisis switch is for label admins. While it's on, DJ pack links
--     stop working, scheduled posts don't go out, and nothing new can be
--     approved for posting (enforced where each of those happens).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. The crisis switch
-- -----------------------------------------------------------------------------
create table public.org_controls (
  org_id             uuid primary key references public.organizations (id) on delete cascade,
  crisis_on          boolean not null default false,
  crisis_reason      text check (char_length(crisis_reason) <= 500),
  crisis_started_at  timestamptz,
  crisis_started_by  uuid references auth.users (id) on delete set null,
  updated_at         timestamptz not null default now(),
  check (not crisis_on or crisis_started_at is not null)
);
comment on table public.org_controls is 'Label-wide switches. crisis_on freezes everything that goes out.';

create or replace function private.in_crisis(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.crisis_on from public.org_controls c where c.org_id = p_org), false)
$$;

create or replace function public.set_crisis(p_org uuid, p_on boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if not private.has_role(p_org, '{label_admin}') then
    raise exception 'Only a label admin can use the crisis switch';
  end if;
  if p_on and v_reason is null then
    raise exception 'Say what''s happening, so the team knows why everything stopped';
  end if;
  insert into public.org_controls (org_id, crisis_on, crisis_reason, crisis_started_at, crisis_started_by)
  values (p_org, p_on, case when p_on then left(v_reason, 500) end, case when p_on then now() end, case when p_on then auth.uid() end)
  on conflict (org_id) do update set
    crisis_on = excluded.crisis_on,
    crisis_reason = excluded.crisis_reason,
    crisis_started_at = excluded.crisis_started_at,
    crisis_started_by = excluded.crisis_started_by,
    updated_at = now();
end;
$$;

-- DJ pack links stop during a crisis.
create or replace function public.pack_open(p_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_send  public.pack_sends;
  v_pack  public.packs;
  v_label text;
  v_name  text;
begin
  select * into v_send from public.pack_sends where token = p_token;
  if not found or v_send.revoked_at is not null or private.in_crisis(v_send.org_id) then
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
  if not found or v_send.revoked_at is not null or private.in_crisis(v_send.org_id) then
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
-- 2. Takedown cases and their evidence
-- -----------------------------------------------------------------------------
create table public.takedown_cases (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations (id) on delete cascade,
  title           text not null check (char_length(title) between 1 and 160),
  kind            text not null default 'copyright' check (kind in ('copyright', 'leak', 'impersonation', 'trademark', 'other')),
  platform        text not null default 'other'
                    check (platform in ('youtube', 'instagram', 'tiktok', 'facebook', 'x', 'soundcloud', 'audiomack', 'spotify', 'website', 'other')),
  infringing_url  text check (infringing_url ~ '^https?://[^[:space:]]+$' and char_length(infringing_url) <= 1000),
  recording_id    uuid,
  status          text not null default 'open' check (status in ('open', 'notice_sent', 'removed', 'refused', 'closed')),
  notice_sent_at  timestamptz,
  resolved_at     timestamptz,
  notes           text check (char_length(notes) <= 4000),
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  foreign key (recording_id, org_id) references public.recordings (id, org_id) on delete set null (recording_id),
  unique (id, org_id)
);
comment on table public.takedown_cases is 'A copy, leak or impersonation being taken down, with its evidence.';

create table public.case_evidence (
  id            bigint generated always as identity primary key,
  org_id        uuid not null,
  case_id       uuid not null,
  kind          text not null check (kind in ('note', 'link', 'file')),
  note          text check (char_length(note) <= 4000),
  url           text check (url ~ '^https?://[^[:space:]]+$' and char_length(url) <= 1000),
  storage_path  text check (char_length(storage_path) <= 300),
  file_name     text check (char_length(file_name) <= 200),
  file_sha256   text check (file_sha256 ~ '^[0-9a-f]{64}$'),
  captured_at   timestamptz not null default now(),
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  prev_hash     text,
  hash          text not null default '',
  foreign key (case_id, org_id) references public.takedown_cases (id, org_id) on delete restrict,
  check ((kind = 'note') = (note is not null and url is null and storage_path is null)),
  check (kind <> 'link' or url is not null),
  check (kind <> 'file' or (storage_path is not null and file_sha256 is not null))
);
comment on table public.case_evidence is 'Append-only, hash-chained evidence for a takedown case.';
create index case_evidence_case_idx on public.case_evidence (case_id, id);

create or replace function private.evidence_hash(e public.case_evidence) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(concat_ws('|', e.prev_hash, e.case_id::text, e.kind, e.note, e.url, e.storage_path,
                                            e.file_sha256, to_char(e.captured_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US')), 'UTF8')), 'hex')
$$;

create or replace function private.evidence_chain() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('fyba_evidence:' || new.case_id::text, 0));
  new.captured_at := clock_timestamp();
  new.created_by := auth.uid();
  select e.hash into new.prev_hash from public.case_evidence e where e.case_id = new.case_id order by e.id desc limit 1;
  new.hash := private.evidence_hash(new);
  return new;
end;
$$;

create or replace function private.evidence_locked() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Evidence can''t be changed or removed. Add a note to correct it.'
    using errcode = 'insufficient_privilege';
end;
$$;

-- First broken item in a case's chain, or null when it's intact.
create or replace function public.verify_case_evidence(p_case uuid) returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare
  r       public.case_evidence;
  v_prev  text := null;
  v_org   uuid;
begin
  select c.org_id into v_org from public.takedown_cases c where c.id = p_case;
  if v_org is null or not private.has_role(v_org, '{label_admin,artist_manager,compliance_legal}') then
    raise exception 'This case isn''t yours to check';
  end if;
  for r in select * from public.case_evidence where case_id = p_case order by id loop
    if r.prev_hash is distinct from v_prev or r.hash <> private.evidence_hash(r) then
      return r.id;
    end if;
    v_prev := r.hash;
  end loop;
  return null;
end;
$$;

create or replace function private.case_prepare() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'notice_sent' and new.notice_sent_at is null then
    new.notice_sent_at := now();
  end if;
  if new.status in ('removed', 'refused', 'closed') and new.resolved_at is null then
    new.resolved_at := now();
  elsif new.status in ('open', 'notice_sent') then
    new.resolved_at := null;
  end if;
  return new;
end;
$$;

create trigger takedown_cases_prepare before insert or update on public.takedown_cases
  for each row execute function private.case_prepare();
create trigger takedown_cases_touch before update on public.takedown_cases
  for each row execute function private.touch_updated_at();
create trigger takedown_cases_audit after insert or update or delete on public.takedown_cases
  for each row execute function private.audit_row();
create trigger case_evidence_chain before insert on public.case_evidence
  for each row execute function private.evidence_chain();
create trigger case_evidence_locked before update or delete on public.case_evidence
  for each row execute function private.evidence_locked();
create trigger case_evidence_no_truncate before truncate on public.case_evidence
  for each statement execute function private.evidence_locked();
create trigger org_controls_audit after insert or update on public.org_controls
  for each row execute function private.audit_row();

-- -----------------------------------------------------------------------------
-- 3. Row-level security
-- -----------------------------------------------------------------------------
alter table public.org_controls   enable row level security;
alter table public.takedown_cases enable row level security;
alter table public.case_evidence  enable row level security;

create policy org_controls_select on public.org_controls for select to authenticated using (private.is_member(org_id));

create policy takedown_cases_select on public.takedown_cases for select to authenticated
  using (private.has_role(org_id, '{label_admin,artist_manager,compliance_legal}'));
create policy takedown_cases_insert on public.takedown_cases for insert to authenticated
  with check (private.has_role(org_id, '{label_admin,artist_manager}'));
create policy takedown_cases_update on public.takedown_cases for update to authenticated
  using (private.has_role(org_id, '{label_admin,artist_manager}')) with check (private.has_role(org_id, '{label_admin,artist_manager}'));

create policy case_evidence_select on public.case_evidence for select to authenticated
  using (private.has_role(org_id, '{label_admin,artist_manager,compliance_legal}'));
create policy case_evidence_insert on public.case_evidence for insert to authenticated
  with check (private.has_role(org_id, '{label_admin,artist_manager}')
              and exists (select 1 from public.takedown_cases c where c.id = case_id and c.org_id = org_id));

revoke all on public.org_controls, public.takedown_cases, public.case_evidence from anon, authenticated;
grant select on public.org_controls to authenticated;
grant select on public.takedown_cases to authenticated;
grant insert (org_id, title, kind, platform, infringing_url, recording_id, notes) on public.takedown_cases to authenticated;
grant update (title, kind, platform, infringing_url, recording_id, status, notes) on public.takedown_cases to authenticated;
grant select on public.case_evidence to authenticated;
grant insert (org_id, case_id, kind, note, url, storage_path, file_name, file_sha256) on public.case_evidence to authenticated;
grant usage on sequence public.case_evidence_id_seq to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Evidence bucket: private. Paths are <case id>/<random>/<file>.
-- -----------------------------------------------------------------------------
create or replace function private.can_see_evidence(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.takedown_cases c
    where c.id::text = split_part(p_name, '/', 1) and private.has_role(c.org_id, '{label_admin,artist_manager,compliance_legal}')
  )
$$;

create or replace function private.can_add_evidence(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.takedown_cases c
    where c.id::text = split_part(p_name, '/', 1) and private.has_role(c.org_id, '{label_admin,artist_manager}')
  )
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('evidence', 'evidence', false, 104857600, null)
on conflict (id) do nothing;

create policy evidence_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'evidence' and private.can_add_evidence(name));
create policy evidence_select on storage.objects for select to authenticated
  using (bucket_id = 'evidence' and private.can_see_evidence(name));

-- -----------------------------------------------------------------------------
-- 5. Function privileges
-- -----------------------------------------------------------------------------
revoke execute on function
  private.in_crisis(uuid), private.evidence_hash(public.case_evidence), private.evidence_chain(),
  private.evidence_locked(), private.case_prepare(), private.can_see_evidence(text), private.can_add_evidence(text)
from public;
grant execute on function private.can_see_evidence(text), private.can_add_evidence(text) to authenticated, service_role;

revoke execute on function public.set_crisis(uuid, boolean, text), public.verify_case_evidence(uuid) from public, anon;
grant execute on function public.set_crisis(uuid, boolean, text), public.verify_case_evidence(uuid) to authenticated;

-- pack_open and pack_download were replaced above; keep them open to anyone with the link.
revoke execute on function public.pack_open(uuid), public.pack_download(uuid, uuid) from public;
grant execute on function public.pack_open(uuid), public.pack_download(uuid, uuid) to anon, authenticated;

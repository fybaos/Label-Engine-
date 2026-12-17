-- =============================================================================
-- Fyba OS — Phase 5: split sheets for e-signature
-- A split sheet freezes a song's writers and shares as they are right now and
-- sends each writer their own signing link. Nobody signs in: the link is the
-- key, and it only ever shows that one sheet.
--
-- The rules that matter:
--   * Shares must total exactly 100% before a sheet goes out.
--   * What's signed is a snapshot with a fingerprint (SHA-256). Editing the
--     splits afterwards never changes a signed sheet; the app shows that the
--     splits moved on, and you send a new sheet.
--   * Sending a new sheet for a song replaces (voids) the open one.
--   * Each signature records the typed name, the time, and the device's
--     address and browser, as evidence.
--   * Signing links are only readable by whoever manages the song, through a
--     function. Artists see who has signed, never the links.
-- =============================================================================

create table public.split_sheets (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  work_id        uuid not null,
  status         text not null default 'out' check (status in ('out', 'signed', 'void')),
  snapshot       jsonb not null,
  fingerprint    text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  note           text check (char_length(note) <= 1000),
  sent_at        timestamptz not null default now(),
  completed_at   timestamptz,
  voided_at      timestamptz,
  void_reason    text check (char_length(void_reason) <= 500),
  created_by     uuid default auth.uid() references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, org_id),
  foreign key (work_id, org_id) references public.works (id, org_id) on delete cascade,
  check ((status = 'signed') = (completed_at is not null)),
  check ((status = 'void') = (voided_at is not null))
);
comment on table public.split_sheets is 'A frozen copy of a song''s splits, out for signature. Rows change only through the split-sheet functions.';
create index split_sheets_work_idx on public.split_sheets (work_id, sent_at desc);
create unique index split_sheets_one_open on public.split_sheets (work_id) where status = 'out';

create table public.split_signatures (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null,
  sheet_id       uuid not null,
  work_id        uuid not null,
  party_id       uuid,
  name           text not null check (char_length(name) between 1 and 160),
  share          numeric(5, 2) not null check (share > 0 and share <= 100),
  token          uuid not null default gen_random_uuid() unique,
  viewed_at      timestamptz,
  signed_at      timestamptz,
  signed_name    text check (char_length(signed_name) <= 160),
  signed_ip      text check (char_length(signed_ip) <= 64),
  signed_agent   text check (char_length(signed_agent) <= 300),
  declined_at    timestamptz,
  decline_reason text check (char_length(decline_reason) <= 1000),
  created_at     timestamptz not null default now(),
  unique (sheet_id, party_id),
  foreign key (sheet_id, org_id) references public.split_sheets (id, org_id) on delete cascade,
  foreign key (party_id, org_id) references public.parties (id, org_id) on delete set null (party_id),
  check (signed_at is null or declined_at is null)
);
comment on column public.split_signatures.token is 'This writer''s signing link. Read it only through split_sheet_links().';
create index split_signatures_sheet_idx on public.split_signatures (sheet_id);
create index split_signatures_party_idx on public.split_signatures (party_id);

create trigger split_sheets_touch before update on public.split_sheets
  for each row execute function private.touch_updated_at();
create trigger split_sheets_audit after insert or update or delete on public.split_sheets
  for each row execute function private.audit_row();
create trigger split_signatures_audit after insert or update or delete on public.split_signatures
  for each row execute function private.audit_row();

-- -----------------------------------------------------------------------------
-- Row-level security: whoever sees the song sees its sheets; nothing is
-- written directly.
-- -----------------------------------------------------------------------------
alter table public.split_sheets     enable row level security;
alter table public.split_signatures enable row level security;

create policy split_sheets_select on public.split_sheets
  for select to authenticated using (private.can_access_work(work_id));
create policy split_signatures_select on public.split_signatures
  for select to authenticated using (private.can_access_work(work_id));

revoke all on public.split_sheets, public.split_signatures from anon, authenticated;
grant select on public.split_sheets to authenticated;
-- Every column but the signing link.
grant select (id, org_id, sheet_id, work_id, party_id, name, share, viewed_at, signed_at, signed_name,
              signed_ip, signed_agent, declined_at, decline_reason, created_at)
  on public.split_signatures to authenticated;

-- -----------------------------------------------------------------------------
-- Functions for whoever manages the song
-- -----------------------------------------------------------------------------

-- The song's writers and shares, frozen for signing.
create or replace function private.split_snapshot(p_work uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'work', jsonb_build_object('title', w.title, 'iswc', w.iswc),
    'artist', (select a.name from public.artists a where a.id = w.artist_id),
    'label', (select o.name from public.organizations o where o.id = w.org_id),
    'recordings', coalesce((
      select jsonb_agg(jsonb_build_object('title', r.title, 'version', r.version, 'isrc', r.isrc) order by r.title, r.isrc)
      from public.recordings r where r.work_id = w.id), '[]'::jsonb),
    'writers', coalesce((
      select jsonb_agg(jsonb_build_object(
               'party_id', p.id,
               'name', p.name,
               'legal_name', p.legal_name,
               'role', ww.role,
               'share', ww.share,
               'pro', p.pro,
               'ipi', p.ipi,
               'publisher', coalesce(pub.name, p.publisher_name))
             order by ww.share desc, p.name, ww.role)
      from public.work_writers ww
      join public.parties p on p.id = ww.party_id
      left join public.parties pub on pub.id = ww.publisher_party_id
      where ww.work_id = w.id), '[]'::jsonb))
  from public.works w where w.id = p_work
$$;

-- Freezes the splits and opens a signing link per writer. Replaces an open sheet.
create or replace function public.send_split_sheet(p_work uuid, p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_work      public.works;
  v_snapshot  jsonb;
  v_total     numeric;
  v_sheet     uuid;
begin
  select * into v_work from public.works where id = p_work;
  if not found or not private.can_manage_work(p_work) then
    raise exception 'Only whoever manages this song can send its split sheet';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('fyba_splits:' || p_work::text, 0));
  select coalesce(sum(ww.share), 0) into v_total from public.work_writers ww where ww.work_id = p_work;
  if v_total = 0 then
    raise exception 'Add the songwriters and their shares first.';
  end if;
  if v_total <> 100 then
    raise exception 'The shares add up to %. They must total exactly 100%% before anyone signs.', rtrim(to_char(v_total, 'FM990.99'), '.') || '%'
      using errcode = 'check_violation';
  end if;

  update public.split_sheets
  set status = 'void', voided_at = now(), void_reason = 'Replaced by a newer split sheet'
  where work_id = p_work and status = 'out';

  v_snapshot := private.split_snapshot(p_work);
  insert into public.split_sheets (org_id, work_id, snapshot, fingerprint, note, created_by)
  values (v_work.org_id, p_work, v_snapshot,
          encode(sha256(convert_to(v_snapshot::text, 'UTF8')), 'hex'),
          nullif(left(trim(coalesce(p_note, '')), 1000), ''), auth.uid())
  returning id into v_sheet;

  insert into public.split_signatures (org_id, sheet_id, work_id, party_id, name, share)
  select v_work.org_id, v_sheet, p_work, ww.party_id, p.name, sum(ww.share)
  from public.work_writers ww join public.parties p on p.id = ww.party_id
  where ww.work_id = p_work
  group by ww.party_id, p.name;

  return v_sheet;
end;
$$;

create or replace function public.void_split_sheet(p_sheet uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_sheet   public.split_sheets;
  v_reason  text := nullif(trim(coalesce(p_reason, '')), '');
begin
  select * into v_sheet from public.split_sheets where id = p_sheet for update;
  if not found or not private.can_manage_work(v_sheet.work_id) then
    raise exception 'Only whoever manages this song can void its split sheet';
  end if;
  if v_sheet.status = 'void' then
    return;
  end if;
  if v_reason is null then
    raise exception 'Say why it''s being voided.';
  end if;
  update public.split_sheets set status = 'void', voided_at = now(), void_reason = left(v_reason, 500),
    completed_at = null
  where id = p_sheet;
end;
$$;

-- Each writer's signing link, for sharing by WhatsApp, DM or email.
create or replace function public.split_sheet_links(p_sheet uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_work uuid;
begin
  select s.work_id into v_work from public.split_sheets s where s.id = p_sheet;
  if v_work is null or not private.can_manage_work(v_work) then
    raise exception 'Only whoever manages this song can see its signing links';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'signature_id', g.id, 'name', g.name, 'token', g.token,
             'email', (select p.email from public.parties p where p.id = g.party_id))
           order by g.share desc, g.name)
    from public.split_signatures g where g.sheet_id = p_sheet), '[]'::jsonb);
end;
$$;

-- -----------------------------------------------------------------------------
-- The signing link (no sign-in; the token is the key)
-- -----------------------------------------------------------------------------
create or replace function private.request_header(p_name text) returns text
language sql stable set search_path = '' as $$
  select nullif(left(coalesce(
    (nullif(current_setting('request.headers', true), '')::jsonb) ->> p_name, ''), 300), '')
$$;

create or replace function public.signer_sheet(p_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_sig    public.split_signatures;
  v_sheet  public.split_sheets;
begin
  if p_token is null then
    return null;
  end if;
  select * into v_sig from public.split_signatures where token = p_token;
  if not found then
    return null;
  end if;
  select * into v_sheet from public.split_sheets where id = v_sig.sheet_id;
  if v_sig.viewed_at is null then
    update public.split_signatures set viewed_at = now() where id = v_sig.id;
  end if;
  return jsonb_build_object(
    'sheet', jsonb_build_object(
      'status', v_sheet.status,
      'snapshot', v_sheet.snapshot,
      'fingerprint', v_sheet.fingerprint,
      'note', v_sheet.note,
      'sent_at', v_sheet.sent_at,
      'completed_at', v_sheet.completed_at,
      'voided_at', v_sheet.voided_at,
      'void_reason', v_sheet.void_reason),
    'me', jsonb_build_object(
      'name', v_sig.name,
      'share', v_sig.share,
      'signed_at', v_sig.signed_at,
      'signed_name', v_sig.signed_name,
      'declined_at', v_sig.declined_at,
      'decline_reason', v_sig.decline_reason),
    'signers', coalesce((
      select jsonb_agg(jsonb_build_object(
               'name', g.name, 'share', g.share, 'signed_at', g.signed_at,
               'signed_name', g.signed_name, 'declined_at', g.declined_at, 'me', g.id = v_sig.id)
             order by g.share desc, g.name)
      from public.split_signatures g where g.sheet_id = v_sheet.id), '[]'::jsonb));
end;
$$;

create or replace function public.sign_split_sheet(p_token uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_sig    public.split_signatures;
  v_sheet  public.split_sheets;
  v_name   text := trim(coalesce(p_name, ''));
begin
  select * into v_sig from public.split_signatures where token = p_token for update;
  if not found then
    raise exception 'This signing link doesn''t work. Ask for a new one.';
  end if;
  select * into v_sheet from public.split_sheets where id = v_sig.sheet_id for update;
  if v_sheet.status = 'void' then
    raise exception 'This split sheet was replaced or withdrawn, so it can''t be signed.';
  end if;
  if v_sig.signed_at is not null then
    return;
  end if;
  if char_length(v_name) not between 2 and 160 then
    raise exception 'Type your full name to sign.';
  end if;
  update public.split_signatures
  set signed_at = now(), signed_name = v_name, declined_at = null, decline_reason = null,
      signed_ip = left(coalesce(private.request_header('cf-connecting-ip'),
                                split_part(private.request_header('x-forwarded-for'), ',', 1)), 64),
      signed_agent = private.request_header('user-agent')
  where id = v_sig.id;
  if not exists (select 1 from public.split_signatures g where g.sheet_id = v_sheet.id and g.signed_at is null) then
    update public.split_sheets set status = 'signed', completed_at = now() where id = v_sheet.id;
  end if;
end;
$$;

create or replace function public.decline_split_sheet(p_token uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_sig     public.split_signatures;
  v_sheet   public.split_sheets;
  v_reason  text := trim(coalesce(p_reason, ''));
begin
  select * into v_sig from public.split_signatures where token = p_token for update;
  if not found then
    raise exception 'This signing link doesn''t work. Ask for a new one.';
  end if;
  select * into v_sheet from public.split_sheets where id = v_sig.sheet_id;
  if v_sheet.status <> 'out' then
    raise exception 'This split sheet isn''t open for signing anymore.';
  end if;
  if v_sig.signed_at is not null then
    raise exception 'You already signed this split sheet.';
  end if;
  if char_length(v_reason) not between 1 and 1000 then
    raise exception 'Say what''s wrong so it can be fixed.';
  end if;
  update public.split_signatures set declined_at = now(), decline_reason = v_reason where id = v_sig.id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Function privileges
-- -----------------------------------------------------------------------------
revoke execute on all functions in schema private from public;
grant execute on function
  private.can_access_work(uuid),
  private.can_manage_work(uuid)
to authenticated, service_role;

revoke execute on function
  public.send_split_sheet(uuid, text),
  public.void_split_sheet(uuid, text),
  public.split_sheet_links(uuid),
  public.signer_sheet(uuid),
  public.sign_split_sheet(uuid, text),
  public.decline_split_sheet(uuid, text)
from public, anon, authenticated;

grant execute on function
  public.send_split_sheet(uuid, text),
  public.void_split_sheet(uuid, text),
  public.split_sheet_links(uuid)
to authenticated;

grant execute on function
  public.signer_sheet(uuid),
  public.sign_split_sheet(uuid, text),
  public.decline_split_sheet(uuid, text)
to anon, authenticated;

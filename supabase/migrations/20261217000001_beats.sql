-- =============================================================================
-- Fyba OS — Phase 4: studio extras
-- Beats you sell, and the licences that sell them: leases (non-exclusive,
-- with caps) and exclusives. Each licence belongs to a studio job, so the
-- money runs through the quote, invoice and payments you already have.
--
-- The rules that matter:
--   * A licence's terms are fixed once it's issued. Fix a mistake by voiding
--     it and issuing a new one.
--   * A beat sold exclusively can't be licensed again (lease or exclusive).
--     Leases issued before the exclusive stay valid, as the licence says.
--   * Licences are numbered in order per label (L-0001 ...).
--   * The client reads and signs their licence through their job link.
--
-- Also: your own producer tag. Upload a short voice tag once; previews use it
-- in place of the bell.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Producer tag on the studio settings
-- -----------------------------------------------------------------------------
alter table public.studio_settings
  add column tag_key  uuid not null default gen_random_uuid() unique,
  add column tag_path text check (char_length(tag_path) <= 300);
comment on column public.studio_settings.tag_key is 'Folder for your producer tag in the previews bucket.';
comment on column public.studio_settings.tag_path is 'Your producer tag (a short MP3). Previews use it in place of the bell.';

alter table public.studio_settings
  add constraint studio_settings_tag_in_folder
  check (tag_path is null or split_part(tag_path, '/', 1) = tag_key::text);

grant update (tag_path) on public.studio_settings to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Tables
-- -----------------------------------------------------------------------------
create table public.beats (
  id                     uuid primary key default gen_random_uuid(),
  org_id                 uuid not null references public.organizations (id) on delete cascade,
  title                  text not null check (char_length(title) between 1 and 120),
  bpm                    int check (bpm between 40 and 300),
  musical_key            text check (char_length(musical_key) <= 12),
  genre                  text check (char_length(genre) <= 60),
  notes                  text check (char_length(notes) <= 1000),
  currency               char(3) not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  lease_price_cents      bigint check (lease_price_cents between 0 and 100000000000),
  exclusive_price_cents  bigint check (exclusive_price_cents between 0 and 100000000000),
  preview_key            uuid not null default gen_random_uuid() unique,
  preview_path           text check (char_length(preview_path) <= 300),
  preview_seconds        numeric(8, 2) check (preview_seconds > 0),
  sold_exclusive_at      timestamptz,
  archived               boolean not null default false,
  created_by             uuid default auth.uid() references auth.users (id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (id, org_id),
  check (preview_path is null or split_part(preview_path, '/', 1) = preview_key::text)
);
comment on table public.beats is 'Beats for sale. sold_exclusive_at is set by issue_licence() and means no more licences.';
create index beats_org_idx on public.beats (org_id, archived, lower(title));

create table public.beat_licences (
  id                      uuid primary key default gen_random_uuid(),
  org_id                  uuid not null,
  beat_id                 uuid not null,
  job_id                  uuid not null,
  kind                    text not null check (kind in ('lease', 'exclusive')),
  status                  text not null default 'draft' check (status in ('draft', 'issued', 'signed', 'void')),
  number                  int check (number > 0),
  licensee_name           text not null check (char_length(licensee_name) between 1 and 160),
  artist_name             text check (char_length(artist_name) <= 120),
  song_title              text check (char_length(song_title) <= 200),
  currency                char(3) not null check (currency ~ '^[A-Z]{3}$'),
  price_cents             bigint not null check (price_cents between 0 and 100000000000),
  stream_limit            bigint check (stream_limit > 0),
  sales_limit             int check (sales_limit > 0),
  video_limit             int check (video_limit >= 0),
  radio                   boolean not null default true,
  live_shows              boolean not null default true,
  term_years              int check (term_years between 1 and 99),
  publishing_percent      numeric(5, 2) not null default 50 check (publishing_percent between 0 and 100),
  master_percent          numeric(5, 2) not null default 0 check (master_percent between 0 and 100),
  credit_line             text check (char_length(credit_line) <= 200),
  extra_terms             text check (char_length(extra_terms) <= 4000),
  governing_law           text check (char_length(governing_law) <= 80),
  issued_at               timestamptz,
  signed_at               timestamptz,
  signed_name             text check (char_length(signed_name) <= 120),
  voided_at               timestamptz,
  void_reason             text check (char_length(void_reason) <= 500),
  created_by              uuid default auth.uid() references auth.users (id) on delete set null,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  unique (org_id, number),
  foreign key (beat_id, org_id) references public.beats (id, org_id) on delete restrict,
  foreign key (job_id, org_id) references public.jobs (id, org_id) on delete restrict,
  check ((status = 'draft') = (issued_at is null)),
  check (status <> 'signed' or signed_at is not null),
  check (signed_at is null or status in ('signed', 'void')),
  check ((status = 'void') = (voided_at is not null))
);
comment on table public.beat_licences is 'Beat leases and exclusives. Terms lock when issued; status moves only through the licence functions.';
comment on column public.beat_licences.stream_limit is 'Streams allowed across all platforms. Null = unlimited.';
comment on column public.beat_licences.publishing_percent is 'The producer''s share of the writer and publishing side of the new song.';
comment on column public.beat_licences.master_percent is 'The producer''s share of master royalties from the new song.';
create index beat_licences_beat_idx on public.beat_licences (beat_id);
create index beat_licences_job_idx on public.beat_licences (job_id);

-- At most one live exclusive per beat, whatever happens.
create unique index beat_licences_one_exclusive on public.beat_licences (beat_id)
  where kind = 'exclusive' and status in ('issued', 'signed');

-- -----------------------------------------------------------------------------
-- 3. Triggers
-- -----------------------------------------------------------------------------

-- Terms are fixed once a licence is issued; the beat and job never change.
create or replace function private.licence_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.beat_id is distinct from old.beat_id or new.job_id is distinct from old.job_id
     or new.org_id is distinct from old.org_id then
    raise exception 'A licence stays with its beat and job' using errcode = 'check_violation';
  end if;
  if old.status <> 'draft' and (
       new.kind, new.licensee_name, new.artist_name, new.song_title, new.currency, new.price_cents,
       new.stream_limit, new.sales_limit, new.video_limit, new.radio, new.live_shows, new.term_years,
       new.publishing_percent, new.master_percent, new.credit_line, new.extra_terms, new.governing_law
     ) is distinct from (
       old.kind, old.licensee_name, old.artist_name, old.song_title, old.currency, old.price_cents,
       old.stream_limit, old.sales_limit, old.video_limit, old.radio, old.live_shows, old.term_years,
       old.publishing_percent, old.master_percent, old.credit_line, old.extra_terms, old.governing_law
     ) then
    raise exception 'This licence is issued, so its terms can''t change. Void it and issue a new one.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- Only drafts can be deleted; issued licences are records.
create or replace function private.licence_no_delete() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status <> 'draft' and current_user = 'authenticated' then
    raise exception 'Issued licences are kept. Void it instead.' using errcode = 'check_violation';
  end if;
  return old;
end;
$$;

create or replace function private.clean_licence() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.licensee_name := trim(new.licensee_name);
  new.artist_name := nullif(trim(coalesce(new.artist_name, '')), '');
  new.song_title := nullif(trim(coalesce(new.song_title, '')), '');
  new.credit_line := nullif(trim(coalesce(new.credit_line, '')), '');
  new.extra_terms := nullif(trim(coalesce(new.extra_terms, '')), '');
  new.governing_law := nullif(trim(coalesce(new.governing_law, '')), '');
  return new;
end;
$$;

create trigger beat_licences_clean before insert or update on public.beat_licences
  for each row execute function private.clean_licence();
create trigger beat_licences_guard before update on public.beat_licences
  for each row execute function private.licence_guard();
create trigger beat_licences_no_delete before delete on public.beat_licences
  for each row execute function private.licence_no_delete();

create trigger beats_touch before update on public.beats
  for each row execute function private.touch_updated_at();
create trigger beat_licences_touch before update on public.beat_licences
  for each row execute function private.touch_updated_at();

create trigger beats_audit after insert or update or delete on public.beats
  for each row execute function private.audit_row();
create trigger beat_licences_audit after insert or update or delete on public.beat_licences
  for each row execute function private.audit_row();

-- -----------------------------------------------------------------------------
-- 4. Row-level security: admins run it, compliance reads it
-- -----------------------------------------------------------------------------
alter table public.beats         enable row level security;
alter table public.beat_licences enable row level security;

create policy beats_select on public.beats
  for select to authenticated using (private.can_see_studio(org_id));
create policy beats_insert on public.beats
  for insert to authenticated
  with check (private.can_run_studio(org_id) and created_by = (select auth.uid()));
create policy beats_update on public.beats
  for update to authenticated using (private.can_run_studio(org_id)) with check (private.can_run_studio(org_id));
create policy beats_delete on public.beats
  for delete to authenticated using (private.can_run_studio(org_id));

create policy beat_licences_select on public.beat_licences
  for select to authenticated using (private.can_see_studio(org_id));
create policy beat_licences_insert on public.beat_licences
  for insert to authenticated
  with check (private.can_run_studio(org_id) and created_by = (select auth.uid()));
create policy beat_licences_update on public.beat_licences
  for update to authenticated using (private.can_run_studio(org_id)) with check (private.can_run_studio(org_id));
create policy beat_licences_delete on public.beat_licences
  for delete to authenticated using (private.can_run_studio(org_id));

revoke all on public.beats, public.beat_licences from anon, authenticated;

grant select, delete on public.beats to authenticated;
grant insert (org_id, title, bpm, musical_key, genre, notes, currency, lease_price_cents, exclusive_price_cents,
              preview_path, preview_seconds, archived)
  on public.beats to authenticated;
grant update (title, bpm, musical_key, genre, notes, currency, lease_price_cents, exclusive_price_cents,
              preview_path, preview_seconds, archived)
  on public.beats to authenticated;

grant select, delete on public.beat_licences to authenticated;
grant insert (org_id, beat_id, job_id, kind, licensee_name, artist_name, song_title, currency, price_cents,
              stream_limit, sales_limit, video_limit, radio, live_shows, term_years, publishing_percent,
              master_percent, credit_line, extra_terms, governing_law)
  on public.beat_licences to authenticated;
grant update (kind, licensee_name, artist_name, song_title, currency, price_cents,
              stream_limit, sales_limit, video_limit, radio, live_shows, term_years, publishing_percent,
              master_percent, credit_line, extra_terms, governing_law)
  on public.beat_licences to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Licence functions (admins)
-- -----------------------------------------------------------------------------

-- Issues a draft: checks the beat is still free, numbers it, locks its terms.
create or replace function public.issue_licence(p_licence uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_lic     public.beat_licences;
  v_beat    public.beats;
  v_number  int;
begin
  select * into v_lic from public.beat_licences where id = p_licence;
  if not found or not private.can_run_studio(v_lic.org_id) then
    raise exception 'Only a label admin can issue licences';
  end if;
  -- One licence decision per beat at a time, and one numbering per label.
  perform pg_advisory_xact_lock(hashtextextended('fyba_beat:' || v_lic.beat_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('fyba_licence:' || v_lic.org_id::text, 0));
  select * into v_lic from public.beat_licences where id = p_licence for update;
  if v_lic.status <> 'draft' then
    return v_lic.number;
  end if;
  select * into v_beat from public.beats where id = v_lic.beat_id for update;
  if v_beat.sold_exclusive_at is not null
     or exists (select 1 from public.beat_licences l
                where l.beat_id = v_lic.beat_id and l.kind = 'exclusive' and l.status in ('issued', 'signed')) then
    raise exception '% was sold exclusively, so it can''t be licensed again.', v_beat.title
      using errcode = 'check_violation';
  end if;
  select coalesce(max(l.number), 0) + 1 into v_number from public.beat_licences l where l.org_id = v_lic.org_id;
  update public.beat_licences set status = 'issued', issued_at = now(), number = v_number where id = p_licence;
  if v_lic.kind = 'exclusive' then
    update public.beats set sold_exclusive_at = now() where id = v_lic.beat_id;
  end if;
  return v_number;
end;
$$;

-- Voids a licence. Voiding an exclusive frees the beat again.
create or replace function public.void_licence(p_licence uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_lic     public.beat_licences;
  v_reason  text := nullif(trim(coalesce(p_reason, '')), '');
begin
  select * into v_lic from public.beat_licences where id = p_licence for update;
  if not found or not private.can_run_studio(v_lic.org_id) then
    raise exception 'Only a label admin can void licences';
  end if;
  if v_lic.status = 'draft' then
    raise exception 'This licence was never issued. Delete the draft instead.';
  end if;
  if v_lic.status = 'void' then
    return;
  end if;
  if v_reason is null then
    raise exception 'Say why it''s being voided.';
  end if;
  update public.beat_licences
  set status = 'void', voided_at = now(), void_reason = left(v_reason, 500)
  where id = p_licence;
  if v_lic.kind = 'exclusive' then
    update public.beats set sold_exclusive_at = null where id = v_lic.beat_id;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. The client link: read and sign licences for this job
-- -----------------------------------------------------------------------------
create or replace function public.client_licences(p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_job     public.jobs;
  v_studio  text;
begin
  if p_token is null then
    return '[]'::jsonb;
  end if;
  select * into v_job from public.jobs where client_token = p_token;
  if not found or v_job.stage = 'lost' then
    return '[]'::jsonb;
  end if;
  select coalesce(nullif(trim(s.business_name), ''), o.name) into v_studio
  from public.organizations o left join public.studio_settings s on s.org_id = o.id
  where o.id = v_job.org_id;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', l.id,
             'number', l.number,
             'kind', l.kind,
             'status', l.status,
             'licensor', v_studio,
             'beat_title', b.title,
             'beat_bpm', b.bpm,
             'beat_key', b.musical_key,
             'beat_preview_path', b.preview_path,
             'licensee_name', l.licensee_name,
             'artist_name', l.artist_name,
             'song_title', l.song_title,
             'currency', l.currency,
             'price_cents', l.price_cents,
             'stream_limit', l.stream_limit,
             'sales_limit', l.sales_limit,
             'video_limit', l.video_limit,
             'radio', l.radio,
             'live_shows', l.live_shows,
             'term_years', l.term_years,
             'publishing_percent', l.publishing_percent,
             'master_percent', l.master_percent,
             'credit_line', l.credit_line,
             'extra_terms', l.extra_terms,
             'governing_law', l.governing_law,
             'issued_at', l.issued_at,
             'signed_at', l.signed_at,
             'signed_name', l.signed_name,
             'voided_at', l.voided_at)
           order by l.number)
    from public.beat_licences l join public.beats b on b.id = l.beat_id
    where l.job_id = v_job.id and l.status in ('issued', 'signed', 'void')), '[]'::jsonb);
end;
$$;

create or replace function public.client_sign_licence(p_token uuid, p_licence uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_job   public.jobs;
  v_lic   public.beat_licences;
  v_name  text := trim(coalesce(p_name, ''));
begin
  select * into v_job from public.jobs where client_token = p_token;
  if not found then
    raise exception 'This link doesn''t work anymore. Ask the studio for a new one.';
  end if;
  if v_job.stage = 'lost' then
    raise exception 'This job is closed. Message the studio directly.';
  end if;
  select * into v_lic from public.beat_licences where id = p_licence and job_id = v_job.id for update;
  if not found then
    raise exception 'That licence isn''t part of this job.';
  end if;
  if v_lic.status = 'signed' then
    return;
  end if;
  if v_lic.status <> 'issued' then
    raise exception 'This licence isn''t open to sign. Ask the studio about it.';
  end if;
  if char_length(v_name) not between 1 and 120 then
    raise exception 'Type your full name to sign.';
  end if;
  update public.beat_licences set status = 'signed', signed_at = now(), signed_name = v_name where id = v_lic.id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Previews bucket: beat previews and the producer tag sit there too
-- -----------------------------------------------------------------------------
create or replace function private.can_write_preview(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.jobs j
    where j.preview_key::text = split_part(p_name, '/', 1)
      and private.can_run_studio(j.org_id)
  ) or exists (
    select 1 from public.beats b
    where b.preview_key::text = split_part(p_name, '/', 1)
      and private.can_run_studio(b.org_id)
  ) or exists (
    select 1 from public.studio_settings s
    where s.tag_key::text = split_part(p_name, '/', 1)
      and private.can_run_studio(s.org_id)
  )
$$;

-- -----------------------------------------------------------------------------
-- 8. Function privileges
-- -----------------------------------------------------------------------------
revoke execute on all functions in schema private from public;
grant execute on function
  private.can_run_studio(uuid),
  private.can_see_studio(uuid),
  private.can_write_preview(text)
to authenticated, service_role;

revoke execute on function
  public.issue_licence(uuid),
  public.void_licence(uuid, text),
  public.client_licences(uuid),
  public.client_sign_licence(uuid, uuid, text)
from public, anon, authenticated;

grant execute on function
  public.issue_licence(uuid),
  public.void_licence(uuid, text)
to authenticated;

grant execute on function
  public.client_licences(uuid),
  public.client_sign_licence(uuid, uuid, text)
to anon, authenticated;

-- =============================================================================
-- Fyba OS — Phase 2: the studio desk
-- Your paid work as a producer, writer and engineer: a rate card with floor
-- prices, clients, and jobs that run inquiry -> quote -> booked -> in
-- progress -> delivered -> done (or lost). Each job has quote lines, booked
-- sessions, delivered versions with watermarked previews and revision rounds,
-- and payments. One invoice number per job, in order.
--
-- The client link: every job has an unguessable token. Clients never sign
-- in; with the link they see their own job only, through four functions:
-- read it, accept the quote, ask for changes, sign off. Full-quality files
-- stay hidden until the balance is paid (or you release them early).
--
-- Access: the studio desk holds your prices, your clients' phone numbers and
-- your money, so only label admins run it. Compliance can read it.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Types and access helpers
-- -----------------------------------------------------------------------------
create type public.studio_service as enum (
  'production', 'beat_lease', 'beat_exclusive', 'writing', 'recording',
  'mixing', 'mastering', 'feature', 'other'
);
create type public.job_stage as enum (
  'inquiry', 'quoted', 'booked', 'in_progress', 'delivered', 'done', 'lost'
);

create or replace function private.can_run_studio(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_role(p_org, '{label_admin}')
$$;

create or replace function private.can_see_studio(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_role(p_org, '{label_admin,compliance_legal}')
$$;

-- -----------------------------------------------------------------------------
-- 2. Tables
-- -----------------------------------------------------------------------------
create table public.studio_settings (
  org_id                uuid primary key references public.organizations (id) on delete cascade,
  business_name         text check (char_length(business_name) <= 120),
  default_currency      char(3) not null default 'USD' check (default_currency ~ '^[A-Z]{3}$'),
  deposit_percent       int not null default 50 check (deposit_percent between 0 and 100),
  revisions_included    int not null default 2 check (revisions_included between 0 and 20),
  quote_valid_days      int not null default 14 check (quote_valid_days between 1 and 365),
  payment_instructions  text check (char_length(payment_instructions) <= 2000),
  terms                 text check (char_length(terms) <= 4000),
  invoice_prefix        text not null default 'INV-' check (invoice_prefix ~ '^[A-Za-z0-9-]{0,12}$'),
  invoice_start         int not null default 1 check (invoice_start between 1 and 999999),
  updated_at            timestamptz not null default now()
);
comment on table public.studio_settings is 'How quotes and invoices go out: business name, defaults, payment instructions, terms.';

create table public.rates (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete cascade,
  service      public.studio_service not null,
  name         text not null check (char_length(name) between 1 and 80),
  unit         text not null default 'song' check (unit in ('song', 'hour', 'session', 'verse', 'beat', 'job')),
  currency     char(3) not null check (currency ~ '^[A-Z]{3}$'),
  price_cents  bigint not null check (price_cents between 0 and 100000000000),
  floor_cents  bigint check (floor_cents >= 0),
  active       boolean not null default true,
  position     int not null default 0,
  notes        text check (char_length(notes) <= 500),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, org_id),
  check (floor_cents is null or floor_cents <= price_cents)
);
comment on table public.rates is 'The rate card. Floor = the least you''ll take; quotes under it need a deliberate yes.';
create index rates_org_idx on public.rates (org_id, position);

create table public.clients (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 160),
  email       text check (char_length(email) <= 254),
  phone       text check (char_length(phone) <= 40),
  instagram   text check (char_length(instagram) <= 60),
  country     text check (country ~ '^[A-Z]{2}$'),
  notes       text check (char_length(notes) <= 2000),
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, org_id)
);
create index clients_org_idx on public.clients (org_id, lower(name));

create table public.jobs (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references public.organizations (id) on delete cascade,
  client_id           uuid not null,
  artist_id           uuid,
  title               text not null check (char_length(title) between 1 and 200),
  source              text not null default 'other'
                        check (source in ('whatsapp', 'instagram', 'email', 'phone', 'referral', 'in_person', 'website', 'other')),
  request             text check (char_length(request) <= 4000),
  stage               public.job_stage not null default 'inquiry',
  currency            char(3) not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  discount_cents      bigint not null default 0 check (discount_cents between 0 and 100000000000),
  deposit_percent     int not null default 50 check (deposit_percent between 0 and 100),
  revisions_included  int not null default 2 check (revisions_included between 0 and 20),
  due_on              date,
  quote_valid_until   date,
  quote_sent_at       timestamptz,
  accepted_at         timestamptz,
  accepted_name       text check (char_length(accepted_name) <= 120),
  invoice_number      int check (invoice_number > 0),
  invoiced_on         date,
  unlock_files        boolean not null default false,
  closed_at           timestamptz,
  lost_reason         text check (char_length(lost_reason) <= 500),
  notes               text check (char_length(notes) <= 4000),
  client_token        uuid not null default gen_random_uuid() unique,
  preview_key         uuid not null default gen_random_uuid() unique,
  created_by          uuid default auth.uid() references auth.users (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (id, org_id),
  unique (org_id, invoice_number),
  foreign key (client_id, org_id) references public.clients (id, org_id) on delete restrict,
  foreign key (artist_id, org_id) references public.artists (id, org_id) on delete set null (artist_id)
);
comment on column public.jobs.client_token is 'The client link. Anyone holding it sees this one job. Reset it to cut off an old link.';
comment on column public.jobs.preview_key is 'Folder for this job''s watermarked previews in the previews bucket.';
comment on column public.jobs.unlock_files is 'Release the full-quality files before the balance is paid.';
create index jobs_org_stage_idx on public.jobs (org_id, stage);
create index jobs_client_idx on public.jobs (client_id);
create index jobs_artist_idx on public.jobs (artist_id);

create table public.job_lines (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null,
  job_id            uuid not null,
  position          int not null default 0,
  service           public.studio_service not null,
  description       text not null check (char_length(description) between 1 and 200),
  quantity          numeric(8, 2) not null default 1 check (quantity > 0 and quantity <= 1000),
  unit              text not null default 'song' check (unit in ('song', 'hour', 'session', 'verse', 'beat', 'job')),
  unit_price_cents  bigint not null check (unit_price_cents between 0 and 100000000000),
  floor_cents       bigint check (floor_cents >= 0),
  rate_id           uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  foreign key (job_id, org_id) references public.jobs (id, org_id) on delete cascade,
  foreign key (rate_id, org_id) references public.rates (id, org_id) on delete set null (rate_id)
);
comment on column public.job_lines.floor_cents is 'Your floor per unit when the line was added, copied from the rate card.';
create index job_lines_job_idx on public.job_lines (job_id, position);
create index job_lines_rate_idx on public.job_lines (rate_id);

create table public.job_sessions (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  job_id      uuid not null,
  kind        text not null default 'recording'
                check (kind in ('recording', 'writing', 'production', 'mixing', 'mastering', 'meeting', 'other')),
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  place       text check (char_length(place) <= 200),
  status      text not null default 'booked' check (status in ('booked', 'done', 'cancelled', 'no_show')),
  notes       text check (char_length(notes) <= 1000),
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  foreign key (job_id, org_id) references public.jobs (id, org_id) on delete cascade,
  check (ends_at > starts_at and ends_at <= starts_at + interval '24 hours')
);
create index job_sessions_org_time_idx on public.job_sessions (org_id, starts_at);
create index job_sessions_job_idx on public.job_sessions (job_id);

create table public.job_versions (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null,
  job_id           uuid not null,
  number           int not null,
  title            text not null check (char_length(title) between 1 and 120),
  kind             text not null default 'mix' check (kind in ('mix', 'master', 'stems', 'beat', 'rough', 'other')),
  note             text check (char_length(note) <= 2000),
  preview_path     text check (char_length(preview_path) <= 300),
  preview_seconds  numeric(8, 2) check (preview_seconds > 0),
  full_url         text check (char_length(full_url) <= 2000 and full_url ~ '^https://[^[:space:]]+$'),
  feedback         text check (char_length(feedback) <= 4000),
  feedback_at      timestamptz,
  feedback_from    text check (feedback_from in ('client', 'studio')),
  approved_at      timestamptz,
  created_by       uuid default auth.uid() references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (job_id, number),
  foreign key (job_id, org_id) references public.jobs (id, org_id) on delete cascade
);
comment on column public.job_versions.full_url is 'Link to the full-quality files (Drive, Dropbox, WeTransfer ...). Shown to the client only once the job is paid.';
comment on column public.job_versions.feedback is 'The revision notes on this version. Each version with notes uses one revision round.';

create table public.job_payments (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  job_id        uuid not null,
  kind          text not null default 'payment' check (kind in ('deposit', 'payment', 'refund')),
  amount_cents  bigint not null check (amount_cents > 0 and amount_cents <= 100000000000),
  method        text not null default 'bank_transfer'
                  check (method in ('bank_transfer', 'cash', 'card', 'paypal', 'lynk', 'wise', 'zelle', 'cash_app', 'other')),
  reference     text check (char_length(reference) <= 120),
  paid_on       date not null default current_date,
  note          text check (char_length(note) <= 500),
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  foreign key (job_id, org_id) references public.jobs (id, org_id) on delete restrict
);
comment on table public.job_payments is 'Money in (deposits, payments) and back out (refunds), in the job''s currency. A job with payments can''t be deleted.';
create index job_payments_job_idx on public.job_payments (job_id);

-- Totals per job, computed one way for the app, the client link and Today.
-- security_invoker: the policies on the tables underneath still decide.
create view public.job_money with (security_invoker = true) as
select
  j.id                                                     as job_id,
  j.org_id,
  coalesce(l.subtotal, 0)::bigint                          as subtotal_cents,
  least(j.discount_cents, coalesce(l.subtotal, 0))::bigint as discount_cents,
  greatest(coalesce(l.subtotal, 0) - j.discount_cents, 0)::bigint as total_cents,
  coalesce(l.floor_total, 0)::bigint                       as floor_cents,
  coalesce(l.lines_below_floor, 0)::int                    as lines_below_floor,
  round(greatest(coalesce(l.subtotal, 0) - j.discount_cents, 0) * j.deposit_percent / 100.0)::bigint as deposit_cents,
  coalesce(p.paid, 0)::bigint                              as paid_cents,
  (greatest(coalesce(l.subtotal, 0) - j.discount_cents, 0) - coalesce(p.paid, 0))::bigint as balance_cents,
  coalesce(v.rounds, 0)::int                               as revisions_used,
  coalesce(v.versions, 0)::int                             as versions,
  coalesce(v.approved, false)                              as signed_off
from public.jobs j
left join lateral (
  select sum(round(x.quantity * x.unit_price_cents))                       as subtotal,
         sum(round(x.quantity * coalesce(x.floor_cents, 0)))               as floor_total,
         count(*) filter (where x.unit_price_cents < x.floor_cents)        as lines_below_floor
  from public.job_lines x
  where x.job_id = j.id
) l on true
left join lateral (
  select sum(case when y.kind = 'refund' then -y.amount_cents else y.amount_cents end) as paid
  from public.job_payments y
  where y.job_id = j.id
) p on true
left join lateral (
  select count(*) filter (where z.feedback is not null) as rounds,
         count(*)                                       as versions,
         bool_or(z.approved_at is not null)             as approved
  from public.job_versions z
  where z.job_id = j.id
) v on true;

-- -----------------------------------------------------------------------------
-- 3. Trigger functions
-- -----------------------------------------------------------------------------
create or replace function private.clean_client() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.name := trim(new.name);
  new.email := nullif(lower(trim(coalesce(new.email, ''))), '');
  new.phone := nullif(trim(coalesce(new.phone, '')), '');
  new.instagram := nullif(regexp_replace(trim(coalesce(new.instagram, '')),
    '^(https?://)?(www\.)?(instagram\.com/)?@?|/+$', '', 'gi'), '');
  return new;
end;
$$;

-- Stage moves stamp their own dates, whoever makes them.
create or replace function private.job_stage_stamps() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.stage is distinct from old.stage then
    if new.stage = 'quoted' and new.quote_sent_at is null then
      new.quote_sent_at := now();
    end if;
    if old.stage = 'quoted' and new.stage in ('booked', 'in_progress', 'delivered', 'done')
       and new.accepted_at is null then
      new.accepted_at := now();
    end if;
    if new.stage in ('done', 'lost') then
      if old.stage not in ('done', 'lost') then
        new.closed_at := now();
      end if;
    else
      new.closed_at := null;
    end if;
  end if;
  return new;
end;
$$;

-- Versions are numbered per job; a preview must sit in its own job's folder;
-- notes are stamped with when, and whether the studio or the client wrote them.
-- Runs with the caller's rights on purpose: current_user tells a direct edit
-- in the app ('authenticated') from the client-link functions.
create or replace function private.version_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_key uuid;
begin
  select j.preview_key into v_key from public.jobs j where j.id = new.job_id;

  if tg_op = 'INSERT' then
    perform pg_advisory_xact_lock(hashtextextended('fyba_version:' || new.job_id::text, 0));
    select coalesce(max(v.number), 0) + 1 into new.number
    from public.job_versions v where v.job_id = new.job_id;
  end if;

  if new.preview_path is not null and split_part(new.preview_path, '/', 1) is distinct from v_key::text then
    raise exception 'That preview file belongs to a different job' using errcode = 'check_violation';
  end if;

  if tg_op = 'INSERT' or new.feedback is distinct from old.feedback then
    if new.feedback is null then
      new.feedback_at := null;
      new.feedback_from := null;
    else
      new.feedback_at := now();
      if current_user = 'authenticated' or new.feedback_from is null then
        new.feedback_from := 'studio';
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- Delivering a version moves the job to "delivered"; booking a session moves
-- an inquiry or open quote to "booked".
create or replace function private.job_follows_work() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'job_versions' then
    update public.jobs j set stage = 'delivered'
    where j.id = new.job_id and j.stage in ('inquiry', 'quoted', 'booked', 'in_progress');
  elsif tg_table_name = 'job_sessions' and new.status = 'booked' then
    update public.jobs j set stage = 'booked'
    where j.id = new.job_id and j.stage in ('inquiry', 'quoted');
  end if;
  return null;
end;
$$;

create trigger clients_clean before insert or update on public.clients
  for each row execute function private.clean_client();

create trigger studio_settings_touch before update on public.studio_settings
  for each row execute function private.touch_updated_at();
create trigger rates_touch before update on public.rates
  for each row execute function private.touch_updated_at();
create trigger clients_touch before update on public.clients
  for each row execute function private.touch_updated_at();
create trigger jobs_touch before update on public.jobs
  for each row execute function private.touch_updated_at();
create trigger job_lines_touch before update on public.job_lines
  for each row execute function private.touch_updated_at();
create trigger job_sessions_touch before update on public.job_sessions
  for each row execute function private.touch_updated_at();
create trigger job_versions_touch before update on public.job_versions
  for each row execute function private.touch_updated_at();

create trigger jobs_stage before update of stage on public.jobs
  for each row execute function private.job_stage_stamps();
create trigger job_versions_guard before insert or update on public.job_versions
  for each row execute function private.version_guard();
create trigger job_versions_delivered after insert on public.job_versions
  for each row execute function private.job_follows_work();
create trigger job_sessions_booked after insert on public.job_sessions
  for each row execute function private.job_follows_work();

create trigger studio_settings_audit after insert or update or delete on public.studio_settings
  for each row execute function private.audit_row();
create trigger rates_audit after insert or update or delete on public.rates
  for each row execute function private.audit_row();
create trigger clients_audit after insert or update or delete on public.clients
  for each row execute function private.audit_row();
create trigger jobs_audit after insert or update or delete on public.jobs
  for each row execute function private.audit_row();
create trigger job_lines_audit after insert or update or delete on public.job_lines
  for each row execute function private.audit_row();
create trigger job_sessions_audit after insert or update or delete on public.job_sessions
  for each row execute function private.audit_row();
create trigger job_versions_audit after insert or update or delete on public.job_versions
  for each row execute function private.audit_row();
create trigger job_payments_audit after insert or update or delete on public.job_payments
  for each row execute function private.audit_row();

-- -----------------------------------------------------------------------------
-- 4. Row-level security: admins run the desk, compliance reads it
-- -----------------------------------------------------------------------------
alter table public.studio_settings enable row level security;
alter table public.rates           enable row level security;
alter table public.clients         enable row level security;
alter table public.jobs            enable row level security;
alter table public.job_lines       enable row level security;
alter table public.job_sessions    enable row level security;
alter table public.job_versions    enable row level security;
alter table public.job_payments    enable row level security;

create policy studio_settings_select on public.studio_settings
  for select to authenticated using (private.can_see_studio(org_id));
create policy studio_settings_insert on public.studio_settings
  for insert to authenticated with check (private.can_run_studio(org_id));
create policy studio_settings_update on public.studio_settings
  for update to authenticated using (private.can_run_studio(org_id)) with check (private.can_run_studio(org_id));

create policy rates_select on public.rates
  for select to authenticated using (private.can_see_studio(org_id));
create policy rates_insert on public.rates
  for insert to authenticated with check (private.can_run_studio(org_id));
create policy rates_update on public.rates
  for update to authenticated using (private.can_run_studio(org_id)) with check (private.can_run_studio(org_id));
create policy rates_delete on public.rates
  for delete to authenticated using (private.can_run_studio(org_id));

create policy clients_select on public.clients
  for select to authenticated using (private.can_see_studio(org_id));
create policy clients_insert on public.clients
  for insert to authenticated
  with check (private.can_run_studio(org_id) and created_by = (select auth.uid()));
create policy clients_update on public.clients
  for update to authenticated using (private.can_run_studio(org_id)) with check (private.can_run_studio(org_id));
create policy clients_delete on public.clients
  for delete to authenticated using (private.can_run_studio(org_id));

create policy jobs_select on public.jobs
  for select to authenticated using (private.can_see_studio(org_id));
create policy jobs_insert on public.jobs
  for insert to authenticated
  with check (private.can_run_studio(org_id) and created_by = (select auth.uid()));
create policy jobs_update on public.jobs
  for update to authenticated using (private.can_run_studio(org_id)) with check (private.can_run_studio(org_id));
create policy jobs_delete on public.jobs
  for delete to authenticated using (private.can_run_studio(org_id));

create policy job_lines_select on public.job_lines
  for select to authenticated using (private.can_see_studio(org_id));
create policy job_lines_insert on public.job_lines
  for insert to authenticated with check (private.can_run_studio(org_id));
create policy job_lines_update on public.job_lines
  for update to authenticated using (private.can_run_studio(org_id)) with check (private.can_run_studio(org_id));
create policy job_lines_delete on public.job_lines
  for delete to authenticated using (private.can_run_studio(org_id));

create policy job_sessions_select on public.job_sessions
  for select to authenticated using (private.can_see_studio(org_id));
create policy job_sessions_insert on public.job_sessions
  for insert to authenticated
  with check (private.can_run_studio(org_id) and created_by = (select auth.uid()));
create policy job_sessions_update on public.job_sessions
  for update to authenticated using (private.can_run_studio(org_id)) with check (private.can_run_studio(org_id));
create policy job_sessions_delete on public.job_sessions
  for delete to authenticated using (private.can_run_studio(org_id));

create policy job_versions_select on public.job_versions
  for select to authenticated using (private.can_see_studio(org_id));
create policy job_versions_insert on public.job_versions
  for insert to authenticated
  with check (private.can_run_studio(org_id) and created_by = (select auth.uid()));
create policy job_versions_update on public.job_versions
  for update to authenticated using (private.can_run_studio(org_id)) with check (private.can_run_studio(org_id));
create policy job_versions_delete on public.job_versions
  for delete to authenticated using (private.can_run_studio(org_id));

create policy job_payments_select on public.job_payments
  for select to authenticated using (private.can_see_studio(org_id));
create policy job_payments_insert on public.job_payments
  for insert to authenticated
  with check (private.can_run_studio(org_id) and created_by = (select auth.uid()));
create policy job_payments_update on public.job_payments
  for update to authenticated using (private.can_run_studio(org_id)) with check (private.can_run_studio(org_id));
create policy job_payments_delete on public.job_payments
  for delete to authenticated using (private.can_run_studio(org_id));

-- -----------------------------------------------------------------------------
-- 5. Grants: nothing for anon; named columns for authenticated
-- -----------------------------------------------------------------------------
revoke all on public.studio_settings, public.rates, public.clients, public.jobs, public.job_lines,
              public.job_sessions, public.job_versions, public.job_payments, public.job_money
  from anon, authenticated;

grant select on public.studio_settings to authenticated;
grant insert (org_id, business_name, default_currency, deposit_percent, revisions_included, quote_valid_days,
              payment_instructions, terms, invoice_prefix, invoice_start)
  on public.studio_settings to authenticated;
grant update (business_name, default_currency, deposit_percent, revisions_included, quote_valid_days,
              payment_instructions, terms, invoice_prefix, invoice_start)
  on public.studio_settings to authenticated;

grant select, delete on public.rates to authenticated;
grant insert (org_id, service, name, unit, currency, price_cents, floor_cents, active, position, notes)
  on public.rates to authenticated;
grant update (service, name, unit, currency, price_cents, floor_cents, active, position, notes)
  on public.rates to authenticated;

grant select, delete on public.clients to authenticated;
grant insert (org_id, name, email, phone, instagram, country, notes) on public.clients to authenticated;
grant update (name, email, phone, instagram, country, notes) on public.clients to authenticated;

grant select, delete on public.jobs to authenticated;
grant insert (org_id, client_id, artist_id, title, source, request, stage, currency, discount_cents,
              deposit_percent, revisions_included, due_on, quote_valid_until, notes)
  on public.jobs to authenticated;
grant update (client_id, artist_id, title, source, request, stage, currency, discount_cents,
              deposit_percent, revisions_included, due_on, quote_valid_until, unlock_files, lost_reason, notes)
  on public.jobs to authenticated;

grant select, delete on public.job_lines to authenticated;
grant insert (org_id, job_id, position, service, description, quantity, unit, unit_price_cents, floor_cents, rate_id)
  on public.job_lines to authenticated;
grant update (position, service, description, quantity, unit, unit_price_cents, floor_cents)
  on public.job_lines to authenticated;

grant select, delete on public.job_sessions to authenticated;
grant insert (org_id, job_id, kind, starts_at, ends_at, place, status, notes) on public.job_sessions to authenticated;
grant update (kind, starts_at, ends_at, place, status, notes) on public.job_sessions to authenticated;

grant select, delete on public.job_versions to authenticated;
grant insert (org_id, job_id, title, kind, note, preview_path, preview_seconds, full_url)
  on public.job_versions to authenticated;
grant update (title, kind, note, preview_path, preview_seconds, full_url, feedback, approved_at)
  on public.job_versions to authenticated;

grant select, delete on public.job_payments to authenticated;
grant insert (org_id, job_id, kind, amount_cents, method, reference, paid_on, note) on public.job_payments to authenticated;
grant update (kind, amount_cents, method, reference, paid_on, note) on public.job_payments to authenticated;

grant select on public.job_money to authenticated;

-- -----------------------------------------------------------------------------
-- 6. Studio RPCs (admins)
-- -----------------------------------------------------------------------------

-- Marks the quote as sent. Refuses a quote under your floor unless you say so.
create or replace function public.send_quote(p_job uuid, p_below_floor_ok boolean default false)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_job   public.jobs;
  v_money public.job_money;
  v_days  int;
begin
  select * into v_job from public.jobs where id = p_job;
  if not found or not private.can_run_studio(v_job.org_id) then
    raise exception 'Only a label admin can send quotes';
  end if;
  if v_job.stage = 'lost' then
    raise exception 'This job is marked lost. Reopen it before sending a quote.';
  end if;
  select * into v_money from public.job_money where job_id = p_job;
  if v_money.total_cents <= 0 then
    raise exception 'Add at least one priced line before sending the quote.';
  end if;
  if v_money.total_cents < v_money.floor_cents and not coalesce(p_below_floor_ok, false) then
    raise exception 'This quote is under your floor price. Confirm to send it anyway.'
      using errcode = 'check_violation';
  end if;
  select s.quote_valid_days into v_days from public.studio_settings s where s.org_id = v_job.org_id;
  update public.jobs
  set stage = case when stage = 'inquiry' then 'quoted'::public.job_stage else stage end,
      quote_sent_at = now(),
      quote_valid_until = coalesce(quote_valid_until, current_date + coalesce(v_days, 14))
  where id = p_job;
end;
$$;

-- Gives the job the label's next invoice number (once; calling again returns it).
create or replace function public.issue_invoice(p_job uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_org     uuid;
  v_number  int;
  v_start   int;
begin
  select j.org_id into v_org from public.jobs j where j.id = p_job;
  if v_org is null or not private.can_run_studio(v_org) then
    raise exception 'Only a label admin can issue invoices';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('fyba_invoice:' || v_org::text, 0));
  select j.invoice_number into v_number from public.jobs j where j.id = p_job;
  if v_number is not null then
    return v_number;
  end if;
  select coalesce(s.invoice_start, 1) into v_start from public.studio_settings s where s.org_id = v_org;
  select greatest(coalesce(max(j.invoice_number), 0) + 1, coalesce(v_start, 1)) into v_number
  from public.jobs j where j.org_id = v_org;
  update public.jobs set invoice_number = v_number, invoiced_on = current_date where id = p_job;
  return v_number;
end;
$$;

-- A new client link; the old one stops working at once.
create or replace function public.reset_client_link(p_job uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_org    uuid;
  v_token  uuid := gen_random_uuid();
begin
  select j.org_id into v_org from public.jobs j where j.id = p_job;
  if v_org is null or not private.can_run_studio(v_org) then
    raise exception 'Only a label admin can reset a client link';
  end if;
  update public.jobs set client_token = v_token where id = p_job;
  return v_token;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. The client link (no sign-in; the token is the key)
-- -----------------------------------------------------------------------------

-- Everything the client may see about their job, and nothing else: no floor
-- prices, private notes, other clients or contact details.
create or replace function public.client_job(p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_job       public.jobs;
  v_money     public.job_money;
  v_settings  public.studio_settings;
  v_studio    text;
  v_quoted    boolean;
  v_unlocked  boolean;
begin
  if p_token is null then
    return null;
  end if;
  select * into v_job from public.jobs where client_token = p_token;
  if not found then
    return null;
  end if;
  select * into v_settings from public.studio_settings where org_id = v_job.org_id;
  select coalesce(nullif(trim(v_settings.business_name), ''), o.name) into v_studio
  from public.organizations o where o.id = v_job.org_id;

  if v_job.stage = 'lost' then
    return jsonb_build_object(
      'closed', true,
      'studio', jsonb_build_object('name', v_studio),
      'job', jsonb_build_object('title', v_job.title, 'stage', v_job.stage));
  end if;

  select * into v_money from public.job_money where job_id = v_job.id;
  v_quoted := v_job.quote_sent_at is not null;
  v_unlocked := v_job.unlock_files or (v_money.total_cents > 0 and v_money.balance_cents <= 0);

  return jsonb_build_object(
    'closed', false,
    'studio', jsonb_build_object(
      'name', v_studio,
      'payment_instructions', v_settings.payment_instructions,
      'terms', v_settings.terms),
    'job', jsonb_build_object(
      'title', v_job.title,
      'stage', v_job.stage,
      'client_name', (select c.name from public.clients c where c.id = v_job.client_id),
      'currency', v_job.currency,
      'due_on', v_job.due_on,
      'quote_sent', v_quoted,
      'quote_valid_until', v_job.quote_valid_until,
      'accepted_at', v_job.accepted_at,
      'accepted_name', v_job.accepted_name,
      'deposit_percent', v_job.deposit_percent,
      'revisions_included', v_job.revisions_included,
      'revisions_used', v_money.revisions_used,
      'invoice', case when v_job.invoice_number is not null
                      then coalesce(v_settings.invoice_prefix, 'INV-') || lpad(v_job.invoice_number::text, 4, '0') end,
      'invoiced_on', v_job.invoiced_on,
      'unlocked', v_unlocked),
    'lines', case when v_quoted then coalesce((
      select jsonb_agg(jsonb_build_object(
               'description', l.description,
               'quantity', l.quantity,
               'unit', l.unit,
               'unit_price_cents', l.unit_price_cents,
               'total_cents', round(l.quantity * l.unit_price_cents)::bigint)
             order by l.position, l.created_at)
      from public.job_lines l where l.job_id = v_job.id), '[]'::jsonb) else '[]'::jsonb end,
    'money', case when v_quoted then jsonb_build_object(
      'subtotal_cents', v_money.subtotal_cents,
      'discount_cents', v_money.discount_cents,
      'total_cents', v_money.total_cents,
      'deposit_cents', v_money.deposit_cents,
      'paid_cents', v_money.paid_cents,
      'balance_cents', v_money.balance_cents) end,
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_object(
               'starts_at', s.starts_at, 'ends_at', s.ends_at, 'place', s.place,
               'kind', s.kind, 'status', s.status)
             order by s.starts_at)
      from public.job_sessions s where s.job_id = v_job.id and s.status <> 'cancelled'), '[]'::jsonb),
    'versions', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', v.id,
               'number', v.number,
               'title', v.title,
               'kind', v.kind,
               'note', v.note,
               'preview_path', v.preview_path,
               'preview_seconds', v.preview_seconds,
               'delivered_at', v.created_at,
               'feedback', v.feedback,
               'feedback_at', v.feedback_at,
               'feedback_from', v.feedback_from,
               'approved_at', v.approved_at,
               'has_full', v.full_url is not null,
               'full_url', case when v_unlocked then v.full_url end)
             order by v.number desc)
      from public.job_versions v where v.job_id = v_job.id), '[]'::jsonb));
end;
$$;

create or replace function public.client_accept_quote(p_token uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_job   public.jobs;
  v_name  text := trim(coalesce(p_name, ''));
begin
  select * into v_job from public.jobs where client_token = p_token for update;
  if not found then
    raise exception 'This link doesn''t work anymore. Ask the studio for a new one.';
  end if;
  if v_job.accepted_at is not null then
    return;
  end if;
  if v_job.stage <> 'quoted' or v_job.quote_sent_at is null then
    raise exception 'This quote isn''t open to accept. Ask the studio about it.';
  end if;
  if v_job.quote_valid_until is not null and v_job.quote_valid_until < current_date then
    raise exception 'This quote expired on %. Ask the studio for a fresh one.',
      to_char(v_job.quote_valid_until, 'FMDD Mon YYYY');
  end if;
  if char_length(v_name) not between 1 and 120 then
    raise exception 'Type your name to accept the quote.';
  end if;
  update public.jobs
  set accepted_at = now(), accepted_name = v_name, stage = 'booked'
  where id = v_job.id;
end;
$$;

-- Revision notes on the newest version. Sending again replaces the notes.
create or replace function public.client_send_feedback(p_token uuid, p_version uuid, p_feedback text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_job      public.jobs;
  v_version  public.job_versions;
  v_text     text := trim(coalesce(p_feedback, ''));
begin
  select * into v_job from public.jobs where client_token = p_token;
  if not found then
    raise exception 'This link doesn''t work anymore. Ask the studio for a new one.';
  end if;
  if v_job.stage in ('done', 'lost') then
    raise exception 'This job is closed. Message the studio directly.';
  end if;
  select * into v_version from public.job_versions where id = p_version and job_id = v_job.id for update;
  if not found then
    raise exception 'That version isn''t part of this job.';
  end if;
  if v_version.number <> (select max(v.number) from public.job_versions v where v.job_id = v_job.id) then
    raise exception 'There''s a newer version. Leave your notes on that one.';
  end if;
  if v_version.approved_at is not null then
    raise exception 'You already signed off on this version.';
  end if;
  if char_length(v_text) not between 1 and 4000 then
    raise exception 'Write what you''d like changed (up to 4,000 characters).';
  end if;
  update public.job_versions
  set feedback = v_text, feedback_from = 'client'
  where id = v_version.id;
end;
$$;

-- The client signs off on the newest version.
create or replace function public.client_approve_version(p_token uuid, p_version uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_job      public.jobs;
  v_version  public.job_versions;
begin
  select * into v_job from public.jobs where client_token = p_token;
  if not found then
    raise exception 'This link doesn''t work anymore. Ask the studio for a new one.';
  end if;
  if v_job.stage = 'lost' then
    raise exception 'This job is closed. Message the studio directly.';
  end if;
  select * into v_version from public.job_versions where id = p_version and job_id = v_job.id for update;
  if not found then
    raise exception 'That version isn''t part of this job.';
  end if;
  if v_version.approved_at is not null then
    return;
  end if;
  if v_version.number <> (select max(v.number) from public.job_versions v where v.job_id = v_job.id) then
    raise exception 'There''s a newer version. Listen to that one first.';
  end if;
  update public.job_versions set approved_at = now() where id = v_version.id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. Previews bucket: watermarked MP3s, public by unguessable path
-- Paths are <job preview_key>/<file>.mp3. Only admins of that job's label can
-- put files in or take them out; anyone with the exact path can play one,
-- and nobody can list the bucket.
-- -----------------------------------------------------------------------------
create or replace function private.can_write_preview(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.jobs j
    where j.preview_key::text = split_part(p_name, '/', 1)
      and private.can_run_studio(j.org_id)
  )
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('previews', 'previews', true, 26214400, array['audio/mpeg'])
on conflict (id) do nothing;

create policy previews_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'previews' and private.can_write_preview(name));
create policy previews_select on storage.objects
  for select to authenticated
  using (bucket_id = 'previews' and private.can_write_preview(name));
create policy previews_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'previews' and private.can_write_preview(name));

-- -----------------------------------------------------------------------------
-- 9. Function privileges
-- -----------------------------------------------------------------------------
revoke execute on all functions in schema private from public;
grant execute on function
  private.can_run_studio(uuid),
  private.can_see_studio(uuid),
  private.can_write_preview(text)
to authenticated, service_role;

revoke execute on function
  public.send_quote(uuid, boolean),
  public.issue_invoice(uuid),
  public.reset_client_link(uuid),
  public.client_job(uuid),
  public.client_accept_quote(uuid, text),
  public.client_send_feedback(uuid, uuid, text),
  public.client_approve_version(uuid, uuid)
from public, anon, authenticated;

grant execute on function
  public.send_quote(uuid, boolean),
  public.issue_invoice(uuid),
  public.reset_client_link(uuid)
to authenticated;

-- The client link works signed in or not.
grant execute on function
  public.client_job(uuid),
  public.client_accept_quote(uuid, text),
  public.client_send_feedback(uuid, uuid, text),
  public.client_approve_version(uuid, uuid)
to anon, authenticated;

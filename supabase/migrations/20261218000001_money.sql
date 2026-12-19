-- =============================================================================
-- Fyba OS — Phase 6: money
-- Artist deals, an append-only ledger (any currency, with the exchange rate
-- locked on the day), royalty statements built from the distributor earnings
-- already loaded on the Numbers page, recoupment, payouts, and payments that
-- clients report from their link.
--
-- Rules:
--   * Nobody edits or deletes a ledger row, not even an admin. A mistake is
--     fixed by reversing the entry, which leaves both rows in the books.
--   * A non-base currency needs its rate, the rate's date and where it came
--     from. There is no default rate.
--   * A statement is a draft until an admin approves it. Approving checks the
--     figures again; if anything changed since the draft, it refuses.
--   * Artists see their own approved statements, never drafts or the ledger.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Artist deals: the artist's royalty share
-- -----------------------------------------------------------------------------
create table public.artist_deals (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organizations (id) on delete cascade,
  artist_id        uuid not null unique,
  royalty_percent  numeric(5, 2) not null check (royalty_percent between 0 and 100),
  frequency        text not null default 'quarterly' check (frequency in ('monthly', 'quarterly', 'semiannual')),
  starts_on        date,
  notes            text check (char_length(notes) <= 2000),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  foreign key (artist_id, org_id) references public.artists (id, org_id) on delete cascade
);
comment on table public.artist_deals is 'What share of net receipts each artist earns, and how often they get a statement.';

-- -----------------------------------------------------------------------------
-- 2. The ledger
-- -----------------------------------------------------------------------------
create table public.ledger_entries (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations (id) on delete cascade,
  artist_id     uuid,
  kind          text not null check (kind in ('expense', 'advance', 'income', 'payout', 'reversal')),
  category      text not null default 'other'
                  check (category in ('recording', 'mixing', 'video', 'artwork', 'marketing', 'ads', 'travel',
                                      'distribution', 'legal', 'advance', 'royalties', 'show', 'merch', 'other')),
  description   text not null check (char_length(description) between 1 and 300),
  occurred_on   date not null default current_date,
  currency      char(3) not null check (currency ~ '^[A-Z]{3}$'),
  amount_minor  bigint not null check (amount_minor > 0 and amount_minor <= 100000000000),
  fx_rate       numeric(20, 10) check (fx_rate > 0),
  fx_date       date,
  fx_source     text check (char_length(fx_source) <= 120),
  base_minor    bigint not null default 0,
  recoupable    boolean not null default false,
  statement_id  uuid,
  reverses      uuid unique references public.ledger_entries (id) on delete restrict,
  reference     text check (char_length(reference) <= 120),
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  foreign key (artist_id, org_id) references public.artists (id, org_id) on delete restrict,
  check (not recoupable or (artist_id is not null and kind in ('expense', 'advance'))),
  check ((kind = 'reversal') = (reverses is not null)),
  check (kind <> 'payout' or statement_id is not null)
);
comment on table public.ledger_entries is 'Every amount of money in or out, append-only. base_minor is the amount in the label''s base currency at the locked rate.';
create index ledger_org_idx on public.ledger_entries (org_id, occurred_on desc);
create index ledger_artist_idx on public.ledger_entries (artist_id, occurred_on);
create index ledger_statement_idx on public.ledger_entries (statement_id);

-- Entries that still count: not reversed, and not reversals themselves.
create view public.ledger_effective with (security_invoker = true) as
select e.*
from public.ledger_entries e
where e.kind <> 'reversal'
  and not exists (select 1 from public.ledger_entries r where r.reverses = e.id);

-- -----------------------------------------------------------------------------
-- 3. Royalty statements
-- -----------------------------------------------------------------------------
create table public.royalty_statements (
  id                        uuid primary key default gen_random_uuid(),
  org_id                    uuid not null references public.organizations (id) on delete cascade,
  artist_id                 uuid not null,
  number                    int check (number > 0),
  status                    text not null default 'draft' check (status in ('draft', 'approved', 'void')),
  period_start              date not null check (extract(day from period_start) = 1),
  period_end                date not null check (extract(day from period_end) = 1),
  currency                  char(3) not null check (currency ~ '^[A-Z]{3}$'),
  fx_rate                   numeric(20, 10) not null check (fx_rate > 0),
  fx_source                 text check (char_length(fx_source) <= 120),
  royalty_percent           numeric(5, 2) not null,
  earnings_usd              numeric(16, 6) not null default 0,
  earnings_minor            bigint not null default 0,
  artist_share_minor        bigint not null default 0,
  opening_unrecouped_minor  bigint not null default 0,
  recouped_minor            bigint not null default 0,
  closing_unrecouped_minor  bigint not null default 0,
  payable_minor             bigint not null default 0,
  lines                     jsonb not null default '[]'::jsonb,
  costs                     jsonb not null default '[]'::jsonb,
  fingerprint               text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  note                      text check (char_length(note) <= 2000),
  created_by                uuid default auth.uid() references auth.users (id) on delete set null,
  created_at                timestamptz not null default now(),
  approved_by               uuid references auth.users (id) on delete set null,
  approved_at               timestamptz,
  voided_at                 timestamptz,
  void_reason               text check (char_length(void_reason) <= 500),
  foreign key (artist_id, org_id) references public.artists (id, org_id) on delete restrict,
  unique (id, org_id),
  unique (org_id, number),
  check (period_start <= period_end),
  check ((status = 'draft') = (approved_at is null)),
  check ((status = 'void') = (voided_at is not null)),
  check (status = 'draft' or number is not null)
);
comment on table public.royalty_statements is 'A royalty statement for one artist and period: earnings at the deal rate, less recoupment. Frozen once approved.';
create index royalty_statements_artist_idx on public.royalty_statements (artist_id, period_start);

alter table public.ledger_entries
  add foreign key (statement_id, org_id) references public.royalty_statements (id, org_id) on delete restrict;

-- -----------------------------------------------------------------------------
-- 4. Payments clients report from their link, and how they can pay
-- -----------------------------------------------------------------------------
alter table public.studio_settings
  add column paypal_me       text check (paypal_me ~ '^[A-Za-z0-9]{1,20}$'),
  add column pay_link        text check (pay_link ~ '^https://[^[:space:]]+$' and char_length(pay_link) <= 500),
  add column pay_link_label  text check (char_length(pay_link_label) <= 40);
grant update (paypal_me, pay_link, pay_link_label) on public.studio_settings to authenticated;
grant insert (paypal_me, pay_link, pay_link_label) on public.studio_settings to authenticated;

create table public.payment_claims (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  job_id        uuid not null,
  amount_cents  bigint not null check (amount_cents > 0 and amount_cents <= 100000000000),
  method        text not null check (method in ('paypal', 'wipay', 'card', 'bank_transfer', 'lynk', 'other')),
  reference     text check (char_length(reference) <= 120),
  payer_name    text not null check (char_length(payer_name) between 1 and 120),
  status        text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected')),
  payment_id    uuid references public.job_payments (id) on delete set null,
  reason        text check (char_length(reason) <= 500),
  created_at    timestamptz not null default now(),
  decided_by    uuid references auth.users (id) on delete set null,
  decided_at    timestamptz,
  foreign key (job_id, org_id) references public.jobs (id, org_id) on delete cascade,
  check ((status = 'pending') = (decided_at is null))
);
comment on table public.payment_claims is 'A client saying "I''ve paid" from their link. Money counts only once the studio confirms it.';
create index payment_claims_job_idx on public.payment_claims (job_id, status);

-- -----------------------------------------------------------------------------
-- 5. Triggers
-- -----------------------------------------------------------------------------
-- Locks the exchange rate and works out the base-currency amount.
create or replace function private.ledger_prepare() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_base   char(3);
  v_orig   public.ledger_entries;
begin
  select o.base_currency into v_base from public.organizations o where o.id = new.org_id;
  new.currency := upper(new.currency);
  if new.kind = 'reversal' then
    select * into v_orig from public.ledger_entries where id = new.reverses;
    if not found or v_orig.org_id <> new.org_id then
      raise exception 'That entry isn''t in this label''s books';
    end if;
    if v_orig.kind = 'reversal' then
      raise exception 'A reversal can''t be reversed. Add a new entry instead.';
    end if;
    new.artist_id := v_orig.artist_id;
    new.currency := v_orig.currency;
    new.amount_minor := v_orig.amount_minor;
    new.fx_rate := v_orig.fx_rate;
    new.fx_date := v_orig.fx_date;
    new.fx_source := v_orig.fx_source;
    new.base_minor := v_orig.base_minor;
    new.category := v_orig.category;
    new.recoupable := false;
    new.statement_id := v_orig.statement_id;
    return new;
  end if;
  if new.currency = v_base then
    new.fx_rate := 1;
    new.fx_date := coalesce(new.fx_date, new.occurred_on);
  elsif new.fx_rate is null or new.fx_date is null or nullif(trim(coalesce(new.fx_source, '')), '') is null then
    raise exception 'An amount in % needs the exchange rate to %, the date of that rate and where it came from.', new.currency, v_base
      using errcode = 'check_violation';
  end if;
  new.base_minor := round(new.amount_minor * new.fx_rate);
  if new.base_minor <= 0 then
    raise exception 'That rate makes the amount zero in %', v_base using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create or replace function private.ledger_append_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Ledger entries can''t be changed or deleted. Reverse the entry instead.'
    using errcode = 'insufficient_privilege';
end;
$$;

-- Approved statements are frozen; only voiding is allowed afterwards.
create or replace function private.statement_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'Only draft statements can be deleted. Void an approved one instead.';
    end if;
    return old;
  end if;
  if new.artist_id <> old.artist_id or new.org_id <> old.org_id then
    raise exception 'A statement stays with its artist';
  end if;
  if old.status = 'void' then
    raise exception 'This statement was voided and can''t change';
  end if;
  if old.status = 'approved' and (
       new.status not in ('approved', 'void')
       or (new.period_start, new.period_end, new.currency, new.fx_rate, new.earnings_minor, new.artist_share_minor,
           new.recouped_minor, new.payable_minor, new.lines, new.costs, new.fingerprint, new.number)
          is distinct from
          (old.period_start, old.period_end, old.currency, old.fx_rate, old.earnings_minor, old.artist_share_minor,
           old.recouped_minor, old.payable_minor, old.lines, old.costs, old.fingerprint, old.number)) then
    raise exception 'An approved statement can''t change. Void it and make a new one.';
  end if;
  return new;
end;
$$;

create trigger ledger_prepare before insert on public.ledger_entries
  for each row execute function private.ledger_prepare();
create trigger ledger_no_update before update or delete on public.ledger_entries
  for each row execute function private.ledger_append_only();
create trigger ledger_audit after insert on public.ledger_entries
  for each row execute function private.audit_row();

create trigger artist_deals_touch before update on public.artist_deals
  for each row execute function private.touch_updated_at();
create trigger artist_deals_audit after insert or update or delete on public.artist_deals
  for each row execute function private.audit_row();

create trigger royalty_statements_guard before update or delete on public.royalty_statements
  for each row execute function private.statement_guard();
create trigger royalty_statements_audit after insert or update or delete on public.royalty_statements
  for each row execute function private.audit_row();

create trigger payment_claims_audit after insert or update or delete on public.payment_claims
  for each row execute function private.audit_row();

-- -----------------------------------------------------------------------------
-- 6. Row-level security
-- -----------------------------------------------------------------------------
alter table public.artist_deals       enable row level security;
alter table public.ledger_entries     enable row level security;
alter table public.royalty_statements enable row level security;
alter table public.payment_claims     enable row level security;

-- Deals: the artist and their team can read their deal; admins set it.
create policy artist_deals_select on public.artist_deals
  for select to authenticated
  using (private.can_access_artist(artist_id) and not private.has_role(org_id, '{street_team,collaborator}'));
create policy artist_deals_insert on public.artist_deals
  for insert to authenticated with check (private.has_role(org_id, '{label_admin}'));
create policy artist_deals_update on public.artist_deals
  for update to authenticated
  using (private.has_role(org_id, '{label_admin}')) with check (private.has_role(org_id, '{label_admin}'));
create policy artist_deals_delete on public.artist_deals
  for delete to authenticated using (private.has_role(org_id, '{label_admin}'));

-- Ledger: admins and compliance see it all; managers see their artists' rows.
create policy ledger_select on public.ledger_entries
  for select to authenticated
  using (
    private.has_role(org_id, '{label_admin,compliance_legal}')
    or (artist_id is not null and private.can_manage_artist(artist_id))
  );
create policy ledger_insert on public.ledger_entries
  for insert to authenticated
  with check (
    private.has_role(org_id, '{label_admin}')
    and kind in ('expense', 'advance', 'income', 'reversal')
    and created_by = (select auth.uid())
  );

-- Statements: managers see their artists' (drafts too); artists see their own
-- once approved; compliance reads all. Admins write.
create policy royalty_statements_select on public.royalty_statements
  for select to authenticated
  using (
    private.has_role(org_id, '{label_admin,compliance_legal}')
    or private.can_manage_artist(artist_id)
    or (status <> 'draft' and private.has_role(org_id, '{signed_artist}') and private.can_access_artist(artist_id))
  );
create policy royalty_statements_update on public.royalty_statements
  for update to authenticated
  using (private.has_role(org_id, '{label_admin}')) with check (private.has_role(org_id, '{label_admin}'));
create policy royalty_statements_delete on public.royalty_statements
  for delete to authenticated using (private.has_role(org_id, '{label_admin}') and status = 'draft');

create policy payment_claims_select on public.payment_claims
  for select to authenticated using (private.can_see_studio(org_id));

revoke all on public.artist_deals, public.ledger_entries, public.royalty_statements, public.payment_claims
  from anon, authenticated;
revoke all on public.ledger_effective from anon, authenticated;

grant select, delete on public.artist_deals to authenticated;
grant insert (org_id, artist_id, royalty_percent, frequency, starts_on, notes) on public.artist_deals to authenticated;
grant update (royalty_percent, frequency, starts_on, notes) on public.artist_deals to authenticated;

grant select on public.ledger_entries, public.ledger_effective to authenticated;
grant insert (org_id, artist_id, kind, category, description, occurred_on, currency, amount_minor,
              fx_rate, fx_date, fx_source, recoupable, reverses, reference)
  on public.ledger_entries to authenticated;

grant select, delete on public.royalty_statements to authenticated;
grant update (note) on public.royalty_statements to authenticated;

grant select on public.payment_claims to authenticated;

-- -----------------------------------------------------------------------------
-- 7. Statement figures, worked out in one place
-- -----------------------------------------------------------------------------
-- Everything a statement shows, for an artist and period, without saving.
-- p_exclude leaves one statement out of "already recouped", so a draft can be
-- refreshed or approved without counting itself.
create or replace function private.statement_figures(
  p_artist uuid, p_from date, p_to date, p_rate numeric, p_exclude uuid default null
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_org         uuid;
  v_percent     numeric;
  v_usd         numeric;
  v_earn        bigint;
  v_share       bigint;
  v_costs       bigint;
  v_recouped    bigint;
  v_opening     bigint;
  v_take        bigint;
  v_lines       jsonb;
  v_cost_lines  jsonb;
begin
  select a.org_id into v_org from public.artists a where a.id = p_artist;
  select d.royalty_percent into v_percent from public.artist_deals d where d.artist_id = p_artist;
  if v_percent is null then
    raise exception 'Set this artist''s royalty share first (Money → Deals).';
  end if;

  select coalesce(jsonb_agg(x order by x.revenue desc), '[]'::jsonb), coalesce(sum(x.revenue), 0)
  into v_lines, v_usd
  from (
    select coalesce(r.title, 'Unmatched ISRC ' || coalesce(s.isrc, '?')) as title,
           s.isrc,
           sum(s.units)::bigint as units,
           round(sum(s.revenue), 6) as revenue
    from public.track_stats s
    left join public.recordings r on r.id = s.recording_id
    where s.artist_id = p_artist and s.month between p_from and p_to
    group by r.title, s.isrc
  ) x;

  v_earn := round(v_usd * 100 * p_rate);
  v_share := round(v_earn * v_percent / 100);

  select coalesce(sum(e.base_minor), 0) into v_costs
  from public.ledger_effective e
  where e.artist_id = p_artist and e.recoupable and e.occurred_on <= (p_to + interval '1 month' - interval '1 day')::date;
  select coalesce(sum(s.recouped_minor), 0) into v_recouped
  from public.royalty_statements s
  where s.artist_id = p_artist and s.status = 'approved' and s.id is distinct from p_exclude;
  v_opening := greatest(v_costs - v_recouped, 0);
  v_take := least(v_share, v_opening);

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', e.id, 'on', e.occurred_on, 'description', e.description, 'category', e.category,
           'currency', e.currency, 'amount_minor', e.amount_minor, 'base_minor', e.base_minor)
           order by e.occurred_on, e.created_at), '[]'::jsonb)
  into v_cost_lines
  from public.ledger_effective e
  where e.artist_id = p_artist and e.recoupable
    and e.occurred_on between p_from and (p_to + interval '1 month' - interval '1 day')::date;

  return jsonb_build_object(
    'royalty_percent', v_percent,
    'earnings_usd', round(v_usd, 6),
    'earnings_minor', v_earn,
    'artist_share_minor', v_share,
    'opening_unrecouped_minor', v_opening,
    'recouped_minor', v_take,
    'closing_unrecouped_minor', v_opening - v_take,
    'payable_minor', v_share - v_take,
    'lines', v_lines,
    'costs', v_cost_lines);
end;
$$;

create or replace function private.statement_fingerprint(p_figures jsonb, p_from date, p_to date, p_rate numeric)
returns text language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(
    jsonb_build_object('figures', p_figures, 'from', p_from, 'to', p_to, 'rate', p_rate)::text, 'UTF8')), 'hex')
$$;

-- -----------------------------------------------------------------------------
-- 8. Statement functions
-- -----------------------------------------------------------------------------
create or replace function public.create_royalty_statement(
  p_artist uuid, p_from date, p_to date, p_fx_rate numeric default null, p_fx_source text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_org     uuid;
  v_base    char(3);
  v_rate    numeric := p_fx_rate;
  v_from    date := date_trunc('month', p_from)::date;
  v_to      date := date_trunc('month', p_to)::date;
  v_fig     jsonb;
  v_id      uuid;
begin
  select a.org_id, o.base_currency into v_org, v_base
  from public.artists a join public.organizations o on o.id = a.org_id where a.id = p_artist;
  if v_org is null or not private.has_role(v_org, '{label_admin}') then
    raise exception 'Only a label admin can make royalty statements';
  end if;
  if v_from is null or v_to is null or v_from > v_to then
    raise exception 'Pick a period: the first month, then the last.';
  end if;
  if v_base = 'USD' then
    v_rate := 1;
  elsif v_rate is null or v_rate <= 0 or nullif(trim(coalesce(p_fx_source, '')), '') is null then
    raise exception 'Earnings are in US dollars. Give the rate from USD to % and where it came from.', v_base
      using errcode = 'check_violation';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('fyba_statement:' || p_artist::text, 0));
  if exists (select 1 from public.royalty_statements s
             where s.artist_id = p_artist and s.status <> 'void'
               and s.period_start <= v_to and s.period_end >= v_from) then
    raise exception 'This artist already has a statement covering part of that period.'
      using errcode = 'unique_violation';
  end if;

  v_fig := private.statement_figures(p_artist, v_from, v_to, v_rate);
  insert into public.royalty_statements (
    org_id, artist_id, period_start, period_end, currency, fx_rate, fx_source, royalty_percent,
    earnings_usd, earnings_minor, artist_share_minor, opening_unrecouped_minor, recouped_minor,
    closing_unrecouped_minor, payable_minor, lines, costs, fingerprint)
  values (
    v_org, p_artist, v_from, v_to, v_base, v_rate,
    case when v_base = 'USD' then null else left(trim(p_fx_source), 120) end,
    (v_fig ->> 'royalty_percent')::numeric,
    (v_fig ->> 'earnings_usd')::numeric, (v_fig ->> 'earnings_minor')::bigint,
    (v_fig ->> 'artist_share_minor')::bigint, (v_fig ->> 'opening_unrecouped_minor')::bigint,
    (v_fig ->> 'recouped_minor')::bigint, (v_fig ->> 'closing_unrecouped_minor')::bigint,
    (v_fig ->> 'payable_minor')::bigint, v_fig -> 'lines', v_fig -> 'costs',
    private.statement_fingerprint(v_fig, v_from, v_to, v_rate))
  returning id into v_id;
  return v_id;
end;
$$;

-- Works the draft's figures out again from today's numbers.
create or replace function public.refresh_royalty_statement(p_statement uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_st   public.royalty_statements;
  v_fig  jsonb;
begin
  select * into v_st from public.royalty_statements where id = p_statement for update;
  if not found or not private.has_role(v_st.org_id, '{label_admin}') then
    raise exception 'Only a label admin can change royalty statements';
  end if;
  if v_st.status <> 'draft' then
    raise exception 'Only a draft can be refreshed';
  end if;
  v_fig := private.statement_figures(v_st.artist_id, v_st.period_start, v_st.period_end, v_st.fx_rate, v_st.id);
  update public.royalty_statements set
    royalty_percent = (v_fig ->> 'royalty_percent')::numeric,
    earnings_usd = (v_fig ->> 'earnings_usd')::numeric,
    earnings_minor = (v_fig ->> 'earnings_minor')::bigint,
    artist_share_minor = (v_fig ->> 'artist_share_minor')::bigint,
    opening_unrecouped_minor = (v_fig ->> 'opening_unrecouped_minor')::bigint,
    recouped_minor = (v_fig ->> 'recouped_minor')::bigint,
    closing_unrecouped_minor = (v_fig ->> 'closing_unrecouped_minor')::bigint,
    payable_minor = (v_fig ->> 'payable_minor')::bigint,
    lines = v_fig -> 'lines',
    costs = v_fig -> 'costs',
    fingerprint = private.statement_fingerprint(v_fig, v_st.period_start, v_st.period_end, v_st.fx_rate)
  where id = p_statement;
end;
$$;

create or replace function public.approve_royalty_statement(p_statement uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_st      public.royalty_statements;
  v_fig     jsonb;
  v_number  int;
begin
  select * into v_st from public.royalty_statements where id = p_statement;
  if not found or not private.has_role(v_st.org_id, '{label_admin}') then
    raise exception 'Only a label admin can approve royalty statements';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('fyba_statement:' || v_st.artist_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('fyba_statement_no:' || v_st.org_id::text, 0));
  select * into v_st from public.royalty_statements where id = p_statement for update;
  if v_st.status <> 'draft' then
    raise exception 'This statement isn''t a draft any more';
  end if;
  v_fig := private.statement_figures(v_st.artist_id, v_st.period_start, v_st.period_end, v_st.fx_rate, v_st.id);
  if private.statement_fingerprint(v_fig, v_st.period_start, v_st.period_end, v_st.fx_rate) <> v_st.fingerprint then
    raise exception 'The numbers changed since this draft was made. Refresh it and check it again.'
      using errcode = 'serialization_failure';
  end if;
  select coalesce(max(s.number), 0) + 1 into v_number from public.royalty_statements s where s.org_id = v_st.org_id;
  update public.royalty_statements
  set status = 'approved', number = v_number, approved_by = auth.uid(), approved_at = now()
  where id = p_statement;
  return v_number;
end;
$$;

create or replace function public.void_royalty_statement(p_statement uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_st      public.royalty_statements;
  v_reason  text := nullif(trim(coalesce(p_reason, '')), '');
begin
  select * into v_st from public.royalty_statements where id = p_statement for update;
  if not found or not private.has_role(v_st.org_id, '{label_admin}') then
    raise exception 'Only a label admin can void royalty statements';
  end if;
  if v_st.status <> 'approved' then
    raise exception 'Only an approved statement can be voided. Delete a draft instead.';
  end if;
  if v_reason is null then
    raise exception 'Say why this statement is being voided';
  end if;
  if exists (select 1 from public.ledger_effective e where e.statement_id = p_statement and e.kind = 'payout') then
    raise exception 'Money was paid on this statement. Reverse those payouts first.';
  end if;
  update public.royalty_statements
  set status = 'void', voided_at = now(), void_reason = left(v_reason, 500)
  where id = p_statement;
end;
$$;

-- Pays an artist against an approved statement, in the statement's currency.
create or replace function public.record_payout(
  p_statement uuid, p_amount_minor bigint, p_paid_on date default current_date, p_reference text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_st    public.royalty_statements;
  v_paid  bigint;
  v_id    uuid;
begin
  select * into v_st from public.royalty_statements where id = p_statement;
  if not found or not private.has_role(v_st.org_id, '{label_admin}') then
    raise exception 'Only a label admin can record payouts';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('fyba_statement:' || v_st.artist_id::text, 0));
  select * into v_st from public.royalty_statements where id = p_statement for update;
  if v_st.status <> 'approved' then
    raise exception 'Approve the statement before paying it';
  end if;
  select coalesce(sum(e.amount_minor), 0) into v_paid
  from public.ledger_effective e where e.statement_id = p_statement and e.kind = 'payout';
  if p_amount_minor is null or p_amount_minor <= 0 or v_paid + p_amount_minor > v_st.payable_minor then
    raise exception 'That''s more than is still owed on this statement (% left).', v_st.payable_minor - v_paid
      using errcode = 'check_violation';
  end if;
  insert into public.ledger_entries (org_id, artist_id, kind, category, description, occurred_on, currency,
                                     amount_minor, statement_id, reference, created_by)
  values (v_st.org_id, v_st.artist_id, 'payout', 'royalties',
          format('Royalty payout, statement S-%s', lpad(v_st.number::text, 4, '0')),
          coalesce(p_paid_on, current_date), v_st.currency, p_amount_minor, p_statement,
          left(nullif(trim(coalesce(p_reference, '')), ''), 120), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- What each artist still owes back (unrecouped) and is owed (approved, unpaid).
create or replace function public.artist_balances(p_org uuid) returns table (
  artist_id uuid, unrecouped_minor bigint, owed_minor bigint, paid_minor bigint
)
language sql stable security definer set search_path = '' as $$
  select a.id,
         greatest(coalesce(c.costs, 0) - coalesce(s.recouped, 0), 0)::bigint,
         (coalesce(s.payable, 0) - coalesce(p.paid, 0))::bigint,
         coalesce(p.paid, 0)::bigint
  from public.artists a
  left join lateral (select sum(e.base_minor) costs from public.ledger_effective e
                     where e.artist_id = a.id and e.recoupable) c on true
  left join lateral (select sum(x.recouped_minor) recouped, sum(x.payable_minor) payable
                     from public.royalty_statements x where x.artist_id = a.id and x.status = 'approved') s on true
  left join lateral (select sum(e.amount_minor) paid from public.ledger_effective e
                     join public.royalty_statements x on x.id = e.statement_id and x.status = 'approved'
                     where e.artist_id = a.id and e.kind = 'payout') p on true
  where a.org_id = p_org
    and (private.has_role(p_org, '{label_admin,compliance_legal}') or private.can_manage_artist(a.id))
$$;

-- -----------------------------------------------------------------------------
-- 9. Client payments
-- -----------------------------------------------------------------------------
-- How the client can pay and what's due now: the deposit until it's covered,
-- then the balance.
create or replace function public.client_payment_options(p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_job       public.jobs;
  v_money     public.job_money;
  v_settings  public.studio_settings;
  v_due       bigint;
begin
  select * into v_job from public.jobs where client_token = p_token;
  if not found or v_job.stage = 'lost' or v_job.quote_sent_at is null then
    return null;
  end if;
  select * into v_money from public.job_money where job_id = v_job.id;
  select * into v_settings from public.studio_settings where org_id = v_job.org_id;
  v_due := case when v_money.paid_cents < v_money.deposit_cents then v_money.deposit_cents - v_money.paid_cents
                else v_money.balance_cents end;
  return jsonb_build_object(
    'currency', v_job.currency,
    'due_cents', greatest(v_due, 0),
    'is_deposit', v_money.paid_cents < v_money.deposit_cents,
    'balance_cents', greatest(v_money.balance_cents, 0),
    'reference', case when v_job.invoice_number is not null
                      then coalesce(v_settings.invoice_prefix, 'INV-') || lpad(v_job.invoice_number::text, 4, '0')
                      else left(v_job.title, 60) end,
    'paypal_me', v_settings.paypal_me,
    'pay_link', v_settings.pay_link,
    'pay_link_label', v_settings.pay_link_label,
    'pending', (select coalesce(jsonb_agg(jsonb_build_object(
                  'amount_cents', c.amount_cents, 'method', c.method, 'created_at', c.created_at)
                  order by c.created_at), '[]'::jsonb)
                from public.payment_claims c where c.job_id = v_job.id and c.status = 'pending'));
end;
$$;

create or replace function public.client_report_payment(
  p_token uuid, p_amount_cents bigint, p_method text, p_reference text, p_name text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_job   public.jobs;
  v_name  text := nullif(trim(coalesce(p_name, '')), '');
begin
  select * into v_job from public.jobs where client_token = p_token;
  if not found or v_job.stage = 'lost' or v_job.quote_sent_at is null then
    raise exception 'This link isn''t taking payments';
  end if;
  if v_name is null then
    raise exception 'Type the name the payment was made under';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'Enter the amount you paid';
  end if;
  if p_method is null or p_method not in ('paypal', 'wipay', 'card', 'bank_transfer', 'lynk', 'other') then
    raise exception 'Pick how you paid';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('fyba_claim:' || v_job.id::text, 0));
  if (select count(*) from public.payment_claims c where c.job_id = v_job.id and c.status = 'pending') >= 5 then
    raise exception 'There are already payments waiting to be confirmed. The studio will check them first.';
  end if;
  insert into public.payment_claims (org_id, job_id, amount_cents, method, reference, payer_name)
  values (v_job.org_id, v_job.id, p_amount_cents, p_method,
          left(nullif(trim(coalesce(p_reference, '')), ''), 120), left(v_name, 120));
end;
$$;

create or replace function public.confirm_payment_claim(p_claim uuid, p_amount_cents bigint default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_claim  public.payment_claims;
  v_kind   text;
  v_money  public.job_money;
  v_id     uuid;
begin
  select * into v_claim from public.payment_claims where id = p_claim for update;
  if not found or not private.can_run_studio(v_claim.org_id) then
    raise exception 'Only a label admin can confirm payments';
  end if;
  if v_claim.status <> 'pending' then
    raise exception 'This payment was already dealt with';
  end if;
  select * into v_money from public.job_money where job_id = v_claim.job_id;
  v_kind := case when v_money.paid_cents < v_money.deposit_cents then 'deposit' else 'payment' end;
  insert into public.job_payments (org_id, job_id, kind, amount_cents, method, reference, note, created_by)
  values (v_claim.org_id, v_claim.job_id, v_kind, coalesce(p_amount_cents, v_claim.amount_cents),
          case v_claim.method when 'wipay' then 'card' else v_claim.method end,
          v_claim.reference, 'Reported by ' || v_claim.payer_name || ' from the client link', auth.uid())
  returning id into v_id;
  update public.payment_claims
  set status = 'confirmed', payment_id = v_id, decided_by = auth.uid(), decided_at = now()
  where id = p_claim;
  return v_id;
end;
$$;

create or replace function public.reject_payment_claim(p_claim uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_claim  public.payment_claims;
begin
  select * into v_claim from public.payment_claims where id = p_claim for update;
  if not found or not private.can_run_studio(v_claim.org_id) then
    raise exception 'Only a label admin can decide on payments';
  end if;
  if v_claim.status <> 'pending' then
    raise exception 'This payment was already dealt with';
  end if;
  update public.payment_claims
  set status = 'rejected', reason = left(nullif(trim(coalesce(p_reason, '')), ''), 500),
      decided_by = auth.uid(), decided_at = now()
  where id = p_claim;
end;
$$;

-- -----------------------------------------------------------------------------
-- 10. Function privileges
-- -----------------------------------------------------------------------------
revoke execute on function
  private.ledger_prepare(), private.ledger_append_only(), private.statement_guard(),
  private.statement_figures(uuid, date, date, numeric, uuid),
  private.statement_fingerprint(jsonb, date, date, numeric)
from public;

revoke execute on function
  public.create_royalty_statement(uuid, date, date, numeric, text),
  public.refresh_royalty_statement(uuid),
  public.approve_royalty_statement(uuid),
  public.void_royalty_statement(uuid, text),
  public.record_payout(uuid, bigint, date, text),
  public.artist_balances(uuid),
  public.confirm_payment_claim(uuid, bigint),
  public.reject_payment_claim(uuid, text),
  public.client_payment_options(uuid),
  public.client_report_payment(uuid, bigint, text, text, text)
from public, anon;

grant execute on function
  public.create_royalty_statement(uuid, date, date, numeric, text),
  public.refresh_royalty_statement(uuid),
  public.approve_royalty_statement(uuid),
  public.void_royalty_statement(uuid, text),
  public.record_payout(uuid, bigint, date, text),
  public.artist_balances(uuid),
  public.confirm_payment_claim(uuid, bigint),
  public.reject_payment_claim(uuid, text)
to authenticated;

grant execute on function
  public.client_payment_options(uuid),
  public.client_report_payment(uuid, bigint, text, text, text)
to anon, authenticated;

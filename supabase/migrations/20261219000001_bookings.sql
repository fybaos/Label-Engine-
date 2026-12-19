-- =============================================================================
-- Fyba OS — Phase 7: bookings and touring
-- A show moves from inquiry to settled: the offer and fee, deposits and the
-- balance, an advancing sheet, the touring party with per diems, costs, and
-- passport-expiry checks.
--
-- Rules:
--   * Shows belong to an artist. Admins and that artist's manager run them;
--     the artist and compliance can read them. Street team and collaborators
--     see nothing.
--   * The stage only moves through move_show(), which checks each step:
--     confirming needs a fee, advancing needs the deposit, the day's contact
--     and nobody whose passport runs out before the show; settling needs every
--     cent of the fee in.
--   * Passport numbers are never stored. Only the expiry date and the issuing
--     country are kept, for the checks.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Shows
-- -----------------------------------------------------------------------------
create table public.shows (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references public.organizations (id) on delete cascade,
  artist_id           uuid not null,
  title               text not null check (char_length(title) between 1 and 160),
  stage               text not null default 'inquiry'
                        check (stage in ('inquiry', 'offered', 'confirmed', 'advanced', 'played', 'settled', 'cancelled')),
  promoter_name       text check (char_length(promoter_name) <= 120),
  promoter_contact    text check (char_length(promoter_contact) <= 200),
  venue               text check (char_length(venue) <= 160),
  city                text check (char_length(city) <= 120),
  country             text check (country ~ '^[A-Z]{2}$'),
  show_date           date not null,
  set_time            text check (char_length(set_time) <= 40),
  currency            char(3) not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  fee_cents           bigint not null default 0 check (fee_cents between 0 and 100000000000),
  bonus_cents         bigint not null default 0 check (bonus_cents between 0 and 100000000000),
  deposit_percent     int not null default 50 check (deposit_percent between 0 and 100),
  commission_percent  numeric(5, 2) not null default 0 check (commission_percent between 0 and 100),
  per_diem_cents      bigint not null default 0 check (per_diem_cents between 0 and 100000000),
  per_diem_days       int not null default 1 check (per_diem_days between 0 and 365),
  -- The advancing sheet
  load_in             text check (char_length(load_in) <= 120),
  soundcheck          text check (char_length(soundcheck) <= 120),
  set_length_minutes  int check (set_length_minutes between 1 and 600),
  day_contact         text check (char_length(day_contact) <= 200),
  hotel               text check (char_length(hotel) <= 300),
  ground_transport    text check (char_length(ground_transport) <= 300),
  hospitality         text check (char_length(hospitality) <= 1000),
  tech_notes          text check (char_length(tech_notes) <= 2000),
  notes               text check (char_length(notes) <= 4000),
  advanced_at         timestamptz,
  played_at           timestamptz,
  settled_at          timestamptz,
  cancelled_at        timestamptz,
  cancel_reason       text check (char_length(cancel_reason) <= 500),
  created_by          uuid default auth.uid() references auth.users (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  foreign key (artist_id, org_id) references public.artists (id, org_id) on delete restrict,
  unique (id, org_id),
  check ((stage = 'cancelled') = (cancelled_at is not null)),
  check ((stage = 'settled') = (settled_at is not null))
);
comment on table public.shows is 'A booking for one artist on one date, from first inquiry to settled, with its advancing sheet.';
create index shows_org_date_idx on public.shows (org_id, show_date);
create index shows_artist_idx on public.shows (artist_id, show_date);

-- -----------------------------------------------------------------------------
-- 2. Money in, the touring party and costs
-- -----------------------------------------------------------------------------
create table public.show_payments (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  show_id       uuid not null,
  kind          text not null default 'deposit' check (kind in ('deposit', 'balance', 'bonus', 'refund')),
  amount_cents  bigint not null check (amount_cents > 0 and amount_cents <= 100000000000),
  method        text not null default 'bank_transfer'
                  check (method in ('bank_transfer', 'cash', 'card', 'paypal', 'wipay', 'lynk', 'wise', 'zelle', 'other')),
  reference     text check (char_length(reference) <= 120),
  paid_on       date not null default current_date,
  note          text check (char_length(note) <= 500),
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  foreign key (show_id, org_id) references public.shows (id, org_id) on delete restrict
);
comment on table public.show_payments is 'Money from the promoter for a show, in the show''s currency. A show with payments can''t be deleted.';
create index show_payments_show_idx on public.show_payments (show_id);

create table public.show_travellers (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null,
  show_id              uuid not null,
  name                 text not null check (char_length(name) between 1 and 120),
  role                 text not null default 'artist' check (role in ('artist', 'dj', 'band', 'manager', 'crew', 'security', 'other')),
  passport_country     text check (passport_country ~ '^[A-Z]{2}$'),
  passport_expires_on  date,
  per_diem             boolean not null default true,
  notes                text check (char_length(notes) <= 500),
  created_at           timestamptz not null default now(),
  foreign key (show_id, org_id) references public.shows (id, org_id) on delete cascade
);
comment on table public.show_travellers is 'Who travels for a show. Only a passport''s expiry date and country are kept, never its number.';
create index show_travellers_show_idx on public.show_travellers (show_id);

create table public.show_costs (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null,
  show_id       uuid not null,
  category      text not null default 'other'
                  check (category in ('flights', 'hotel', 'ground', 'visa', 'production', 'band', 'other')),
  description   text not null check (char_length(description) between 1 and 200),
  amount_cents  bigint not null check (amount_cents > 0 and amount_cents <= 100000000000),
  paid_by       text not null default 'label' check (paid_by in ('label', 'artist', 'promoter')),
  created_at    timestamptz not null default now(),
  foreign key (show_id, org_id) references public.shows (id, org_id) on delete cascade
);
comment on table public.show_costs is 'What a show costs, in the show''s currency, and who pays it. Promoter-paid costs are kept for the record and don''t come off the net.';
create index show_costs_show_idx on public.show_costs (show_id);

-- -----------------------------------------------------------------------------
-- 3. The figures for each show, worked out in one place
-- -----------------------------------------------------------------------------
create view public.show_money with (security_invoker = true) as
select
  s.id                                                                   as show_id,
  s.currency,
  (s.fee_cents + s.bonus_cents)::bigint                                  as gross_cents,
  round(s.fee_cents * s.deposit_percent / 100.0)::bigint                 as deposit_cents,
  coalesce(p.paid, 0)::bigint                                            as paid_cents,
  (s.fee_cents + s.bonus_cents - coalesce(p.paid, 0))::bigint            as balance_cents,
  round((s.fee_cents + s.bonus_cents) * s.commission_percent / 100.0)::bigint as commission_cents,
  coalesce(c.costs, 0)::bigint                                           as costs_cents,
  (s.per_diem_cents * s.per_diem_days * coalesce(t.on_per_diem, 0))::bigint as per_diems_cents,
  (s.fee_cents + s.bonus_cents
     - round((s.fee_cents + s.bonus_cents) * s.commission_percent / 100.0)
     - coalesce(c.costs, 0)
     - s.per_diem_cents * s.per_diem_days * coalesce(t.on_per_diem, 0))::bigint as net_cents
from public.shows s
left join lateral (
  select sum(case when y.kind = 'refund' then -y.amount_cents else y.amount_cents end) paid
  from public.show_payments y where y.show_id = s.id
) p on true
left join lateral (
  select sum(x.amount_cents) costs from public.show_costs x where x.show_id = s.id and x.paid_by <> 'promoter'
) c on true
left join lateral (
  select count(*) on_per_diem from public.show_travellers t where t.show_id = s.id and t.per_diem
) t on true;

-- -----------------------------------------------------------------------------
-- 4. Triggers
-- -----------------------------------------------------------------------------
create or replace function private.show_prepare() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.currency := upper(new.currency);
  new.country := upper(new.country);
  if tg_op = 'UPDATE' then
    if new.artist_id <> old.artist_id or new.org_id <> old.org_id then
      raise exception 'A show stays with its artist. Cancel it and add a new one.';
    end if;
    if old.stage = 'settled' and (new.fee_cents, new.bonus_cents, new.currency, new.commission_percent)
                                 is distinct from (old.fee_cents, old.bonus_cents, old.currency, old.commission_percent) then
      raise exception 'This show is settled; its money can''t change.';
    end if;
    if old.stage <> 'inquiry' and old.stage <> 'offered' and new.currency <> old.currency
       and exists (select 1 from public.show_payments p where p.show_id = old.id) then
      raise exception 'Payments were recorded in %; the currency can''t change now.', old.currency;
    end if;
  end if;
  return new;
end;
$$;

create or replace function private.traveller_prepare() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.passport_country := upper(new.passport_country);
  return new;
end;
$$;

-- Money on a settled show is frozen.
create or replace function private.show_child_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_show uuid := coalesce(new.show_id, old.show_id);
begin
  if exists (select 1 from public.shows s where s.id = v_show and s.stage = 'settled') then
    raise exception 'This show is settled; its money can''t change.';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger shows_prepare before insert or update on public.shows
  for each row execute function private.show_prepare();
create trigger shows_touch before update on public.shows
  for each row execute function private.touch_updated_at();
create trigger shows_audit after insert or update or delete on public.shows
  for each row execute function private.audit_row();

create trigger show_payments_guard before insert or update or delete on public.show_payments
  for each row execute function private.show_child_guard();
create trigger show_costs_guard before insert or update or delete on public.show_costs
  for each row execute function private.show_child_guard();
create trigger show_travellers_prepare before insert or update on public.show_travellers
  for each row execute function private.traveller_prepare();

create trigger show_payments_audit after insert or update or delete on public.show_payments
  for each row execute function private.audit_row();
create trigger show_travellers_audit after insert or update or delete on public.show_travellers
  for each row execute function private.audit_row();
create trigger show_costs_audit after insert or update or delete on public.show_costs
  for each row execute function private.audit_row();

-- -----------------------------------------------------------------------------
-- 5. Row-level security
-- -----------------------------------------------------------------------------
alter table public.shows           enable row level security;
alter table public.show_payments   enable row level security;
alter table public.show_travellers enable row level security;
alter table public.show_costs      enable row level security;

create policy shows_select on public.shows
  for select to authenticated
  using (private.can_access_artist(artist_id) and not private.has_role(org_id, '{street_team,collaborator}'));
create policy shows_insert on public.shows
  for insert to authenticated
  with check (private.can_manage_artist(artist_id) and created_by = (select auth.uid()));
create policy shows_update on public.shows
  for update to authenticated
  using (private.can_manage_artist(artist_id)) with check (private.can_manage_artist(artist_id));
create policy shows_delete on public.shows
  for delete to authenticated using (private.can_manage_artist(artist_id) and stage in ('inquiry', 'offered', 'cancelled'));

-- The child tables follow their show: readable where the show is, written by whoever manages it.
create policy show_payments_select on public.show_payments
  for select to authenticated using (exists (select 1 from public.shows s where s.id = show_id));
create policy show_payments_write on public.show_payments
  for all to authenticated
  using (exists (select 1 from public.shows s where s.id = show_id and s.org_id = org_id and private.can_manage_artist(s.artist_id)))
  with check (exists (select 1 from public.shows s where s.id = show_id and s.org_id = org_id and private.can_manage_artist(s.artist_id)));

create policy show_travellers_select on public.show_travellers
  for select to authenticated using (exists (select 1 from public.shows s where s.id = show_id));
create policy show_travellers_write on public.show_travellers
  for all to authenticated
  using (exists (select 1 from public.shows s where s.id = show_id and s.org_id = org_id and private.can_manage_artist(s.artist_id)))
  with check (exists (select 1 from public.shows s where s.id = show_id and s.org_id = org_id and private.can_manage_artist(s.artist_id)));

create policy show_costs_select on public.show_costs
  for select to authenticated using (exists (select 1 from public.shows s where s.id = show_id));
create policy show_costs_write on public.show_costs
  for all to authenticated
  using (exists (select 1 from public.shows s where s.id = show_id and s.org_id = org_id and private.can_manage_artist(s.artist_id)))
  with check (exists (select 1 from public.shows s where s.id = show_id and s.org_id = org_id and private.can_manage_artist(s.artist_id)));

revoke all on public.shows, public.show_payments, public.show_travellers, public.show_costs, public.show_money
  from anon, authenticated;

grant select, delete on public.shows to authenticated;
grant insert (org_id, artist_id, title, promoter_name, promoter_contact, venue, city, country, show_date, set_time,
              currency, fee_cents, bonus_cents, deposit_percent, commission_percent, per_diem_cents, per_diem_days, notes)
  on public.shows to authenticated;
grant update (title, promoter_name, promoter_contact, venue, city, country, show_date, set_time, currency, fee_cents,
              bonus_cents, deposit_percent, commission_percent, per_diem_cents, per_diem_days, load_in, soundcheck,
              set_length_minutes, day_contact, hotel, ground_transport, hospitality, tech_notes, notes)
  on public.shows to authenticated;

grant select, delete on public.show_payments to authenticated;
grant insert (org_id, show_id, kind, amount_cents, method, reference, paid_on, note) on public.show_payments to authenticated;

grant select, delete on public.show_travellers to authenticated;
grant insert (org_id, show_id, name, role, passport_country, passport_expires_on, per_diem, notes) on public.show_travellers to authenticated;
grant update (name, role, passport_country, passport_expires_on, per_diem, notes) on public.show_travellers to authenticated;

grant select, delete on public.show_costs to authenticated;
grant insert (org_id, show_id, category, description, amount_cents, paid_by) on public.show_costs to authenticated;

grant select on public.show_money to authenticated;

-- -----------------------------------------------------------------------------
-- 6. Moving a show along
-- -----------------------------------------------------------------------------
-- Forward one step at a time, back one step to fix a mistake, or cancel.
create or replace function public.move_show(p_show uuid, p_stage text, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_show    public.shows;
  v_money   public.show_money;
  v_order   text[] := array['inquiry', 'offered', 'confirmed', 'advanced', 'played', 'settled'];
  v_from    int;
  v_to      int;
  v_reason  text := nullif(trim(coalesce(p_reason, '')), '');
  v_name    text;
begin
  select * into v_show from public.shows where id = p_show for update;
  if not found or not private.can_manage_artist(v_show.artist_id) then
    raise exception 'Only a label admin or the artist''s manager can move a show';
  end if;
  if v_show.stage in ('settled', 'cancelled') then
    raise exception 'This show is %; it can''t move any more.', v_show.stage;
  end if;

  if p_stage = 'cancelled' then
    if v_reason is null then
      raise exception 'Say why the show is cancelled';
    end if;
    update public.shows set stage = 'cancelled', cancelled_at = now(), cancel_reason = left(v_reason, 500) where id = p_show;
    return;
  end if;

  v_from := array_position(v_order, v_show.stage);
  v_to := array_position(v_order, p_stage);
  if v_to is null then
    raise exception 'Unknown stage %', p_stage;
  end if;
  if v_to = v_from - 1 and p_stage <> 'settled' then
    update public.shows set stage = p_stage,
      advanced_at = case when v_to < 4 then null else advanced_at end,
      played_at = case when v_to < 5 then null else played_at end
    where id = p_show;
    return;
  end if;
  if v_to <> v_from + 1 then
    raise exception 'A show moves one step at a time (it''s at %).', v_show.stage;
  end if;

  select * into v_money from public.show_money where show_id = p_show;

  if p_stage = 'confirmed' and v_show.fee_cents <= 0 then
    raise exception 'Agree the fee before confirming the show';
  end if;
  if p_stage = 'advanced' then
    if v_money.paid_cents < v_money.deposit_cents then
      raise exception 'The deposit isn''t in yet (% of % received).', v_money.paid_cents, v_money.deposit_cents;
    end if;
    if nullif(trim(coalesce(v_show.day_contact, '')), '') is null then
      raise exception 'Fill in the advancing sheet first: at least who to call on the day.';
    end if;
    select t.name into v_name from public.show_travellers t
    where t.show_id = p_show and t.passport_expires_on is not null and t.passport_expires_on <= v_show.show_date
    limit 1;
    if v_name is not null then
      raise exception '%''s passport runs out before the show. Renew it before advancing.', v_name;
    end if;
  end if;
  if p_stage = 'played' and v_show.show_date > current_date then
    raise exception 'The show hasn''t happened yet';
  end if;
  if p_stage = 'settled' and v_money.balance_cents > 0 then
    raise exception 'The promoter still owes % on this show.', v_money.balance_cents;
  end if;

  update public.shows set
    stage = p_stage,
    advanced_at = case when p_stage = 'advanced' then now() else advanced_at end,
    played_at = case when p_stage = 'played' then now() else played_at end,
    settled_at = case when p_stage = 'settled' then now() else settled_at end
  where id = p_show;
end;
$$;

revoke execute on function
  private.show_prepare(), private.traveller_prepare(), private.show_child_guard()
from public;
revoke execute on function public.move_show(uuid, text, text) from public, anon;
grant execute on function public.move_show(uuid, text, text) to authenticated;

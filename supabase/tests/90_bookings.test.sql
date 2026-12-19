-- =============================================================================
-- Phase 7 bookings tests. Cast as in 10_foundation: A admin, B and C artists,
-- M manager of B, S street team, L compliance, O outsider.
-- =============================================================================
set client_min_messages = notice;

-- -----------------------------------------------------------------------------
-- 1. The manager logs an inquiry for B
-- -----------------------------------------------------------------------------
select tests.login('M');
set role authenticated;

with s as (
  insert into public.shows (org_id, artist_id, title, promoter_name, venue, city, country, show_date, currency, fee_cents, deposit_percent, commission_percent, per_diem_cents, per_diem_days)
  values (tests.id('org'), tests.id('artist_b'), 'Notting Hill weekend', 'Big Promo Ltd', 'Electric Ballroom', 'London', 'gb',
          current_date + 60, 'gbp', 0, 50, 10, 5000, 3)
  returning id
)
select tests.keep('show1', (select id from s));
select tests.eq((select country || currency from public.shows where id = tests.id('show1')), 'GBGBP', 'codes are stored upper-case');
select tests.eq((select stage from public.shows where id = tests.id('show1')), 'inquiry', 'a show starts as an inquiry');

select tests.throws($$update public.shows set stage = 'settled' where id = tests.id('show1')$$, 'permission denied',
  'nobody sets the stage directly');
select tests.throws($$select public.move_show(tests.id('show1'), 'confirmed')$$, 'one step at a time', 'no skipping steps');
select public.move_show(tests.id('show1'), 'offered');
select tests.throws($$select public.move_show(tests.id('show1'), 'confirmed')$$, 'Agree the fee', 'confirming needs a fee');
update public.shows set fee_cents = 400000 where id = tests.id('show1');
select public.move_show(tests.id('show1'), 'confirmed');
select tests.eq((select stage from public.shows where id = tests.id('show1')), 'confirmed', 'the show is confirmed');

-- Touring party and costs
insert into public.show_travellers (org_id, show_id, name, role, passport_country, passport_expires_on)
values (tests.id('org'), tests.id('show1'), 'Artist B', 'artist', 'jm', current_date + 400),
       (tests.id('org'), tests.id('show1'), 'DJ Selecta', 'dj', 'JM', current_date + 30);
insert into public.show_travellers (org_id, show_id, name, role, per_diem)
values (tests.id('org'), tests.id('show1'), 'Promoter driver', 'other', false);
select tests.throws($$insert into public.show_travellers (org_id, show_id, name, passport_number) values (tests.id('org'), tests.id('show1'), 'X', 'A123')$$,
  'passport_number', 'there is nowhere to keep a passport number');
insert into public.show_costs (org_id, show_id, category, description, amount_cents, paid_by)
values (tests.id('org'), tests.id('show1'), 'flights', 'KIN to LHR x2', 180000, 'label'),
       (tests.id('org'), tests.id('show1'), 'hotel', 'Two rooms, three nights', 90000, 'promoter');

select tests.eq((select deposit_cents from public.show_money where show_id = tests.id('show1')), 200000::bigint, 'the deposit is half the fee');
select tests.eq((select per_diems_cents from public.show_money where show_id = tests.id('show1')), 30000::bigint,
  'per diems: two people, three days, the driver left out');
select tests.eq((select costs_cents from public.show_money where show_id = tests.id('show1')), 180000::bigint,
  'promoter-paid costs don''t come off the net');
select tests.eq((select net_cents from public.show_money where show_id = tests.id('show1')), (400000 - 40000 - 180000 - 30000)::bigint,
  'net is the fee less commission, costs and per diems');

-- -----------------------------------------------------------------------------
-- 2. Advancing: deposit, sheet and passports
-- -----------------------------------------------------------------------------
select tests.throws($$select public.move_show(tests.id('show1'), 'advanced')$$, 'deposit isn''t in', 'advancing waits for the deposit');
insert into public.show_payments (org_id, show_id, kind, amount_cents, method, reference)
values (tests.id('org'), tests.id('show1'), 'deposit', 200000, 'bank_transfer', 'BP-001');
select tests.throws($$select public.move_show(tests.id('show1'), 'advanced')$$, 'advancing sheet', 'and for the advancing sheet');
update public.shows set day_contact = 'Sam, +44 7700 900000', load_in = '17:00', soundcheck = '18:00', set_length_minutes = 60
where id = tests.id('show1');
select tests.throws($$select public.move_show(tests.id('show1'), 'advanced')$$, 'DJ Selecta''s passport runs out',
  'a passport that runs out before the show blocks advancing');
update public.show_travellers set passport_expires_on = current_date + 900 where name = 'DJ Selecta';
select public.move_show(tests.id('show1'), 'advanced');
select tests.ok((select advanced_at is not null from public.shows where id = tests.id('show1')), 'the show is advanced');
select tests.throws($$select public.move_show(tests.id('show1'), 'played')$$, 'hasn''t happened yet', 'it can''t be played early');

-- Pretend the date has passed (as the owner, outside the access rules).
reset role;
update public.shows set show_date = current_date - 1 where id = tests.id('show1');
select tests.login('M');
set role authenticated;
select public.move_show(tests.id('show1'), 'played');
select tests.throws($$select public.move_show(tests.id('show1'), 'settled')$$, 'still owes', 'settling needs the balance in');
insert into public.show_payments (org_id, show_id, kind, amount_cents, method)
values (tests.id('org'), tests.id('show1'), 'balance', 200000, 'cash');
select public.move_show(tests.id('show1'), 'settled');
select tests.eq((select stage from public.shows where id = tests.id('show1')), 'settled', 'the show settles');
select tests.throws($$update public.shows set fee_cents = 1 where id = tests.id('show1')$$, 'settled', 'a settled show''s fee is frozen');
select tests.throws($$insert into public.show_payments (org_id, show_id, amount_cents) values (tests.id('org'), tests.id('show1'), 100)$$,
  'settled', 'and so are its payments');
select tests.throws($$select public.move_show(tests.id('show1'), 'played')$$, 'can''t move any more', 'and its stage');
select tests.eq(tests.rows($$delete from public.shows where id = tests.id('show1')$$), 0::bigint, 'a settled show can''t be deleted');

-- Cancelling
with s as (
  insert into public.shows (org_id, artist_id, title, show_date) values (tests.id('org'), tests.id('artist_b'), 'Dropped gig', current_date + 10) returning id
)
select tests.keep('show2', (select id from s));
select tests.throws($$select public.move_show(tests.id('show2'), 'cancelled')$$, 'Say why', 'cancelling needs a reason');
select public.move_show(tests.id('show2'), 'cancelled', 'Promoter pulled out');
select tests.eq((select cancel_reason from public.shows where id = tests.id('show2')), 'Promoter pulled out', 'the reason is kept');

-- -----------------------------------------------------------------------------
-- 3. Who sees what
-- -----------------------------------------------------------------------------
select tests.login('B');
select tests.eq((select count(*) from public.shows where artist_id = tests.id('artist_b')), 2::bigint, 'the artist sees their shows');
select tests.eq((select count(*) from public.show_travellers where show_id = tests.id('show1')), 3::bigint, 'and who travels');
select tests.throws($$select public.move_show(tests.id('show2'), 'offered')$$, 'Only a label admin', 'but can''t move them');
select tests.eq(tests.rows($$update public.shows set title = 'Mine now' where id = tests.id('show2')$$), 0::bigint, 'or edit them');
select tests.throws($$insert into public.shows (org_id, artist_id, title, show_date) values (tests.id('org'), tests.id('artist_b'), 'Self-booked', current_date)$$,
  'row-level security', 'or add them');
select tests.login('C');
select tests.eq((select count(*) from public.shows), 0::bigint, 'another artist sees none of them');
select tests.login('S');
select tests.eq((select count(*) from public.shows) + (select count(*) from public.show_payments), 0::bigint, 'nor does the street team');
select tests.login('L');
select tests.eq((select count(*) from public.shows), 2::bigint, 'compliance reads every show');
select tests.throws($$select public.move_show(tests.id('show2'), 'offered')$$, 'Only a label admin', 'but changes nothing');
select tests.login('O');
select tests.eq((select count(*) from public.shows) + (select count(*) from public.show_money), 0::bigint, 'another label sees nothing');
select tests.throws($$insert into public.show_costs (org_id, show_id, description, amount_cents) values (tests.id('org'), tests.id('show2'), 'x', 1)$$,
  'row-level security', 'or writes into them');
reset role;

select tests.ok((select count(*) > 0 from public.audit_log where table_name = 'shows'), 'shows are in the change history');
select tests.ok((select count(*) > 0 from public.audit_log where table_name = 'show_payments'), 'payments are in the change history');
select tests.ok(private.verify_audit_chain(tests.id('org')) is null, 'the change history still verifies');

select tests.finish();

-- =============================================================================
-- Phase 6 money tests: deals, the append-only ledger, royalty statements with
-- recoupment, payouts and client-reported payments. Cast as in 10_foundation:
-- A admin, B and C artists, M manager of B, S street team, L compliance,
-- O outsider. The label's base currency is USD.
-- =============================================================================
set client_min_messages = notice;

-- Earnings for artist B: two months of a matched song (set up as the owner).
insert into public.recordings (org_id, artist_id, title, isrc)
values (tests.id('org'), tests.id('artist_b'), 'Money Song', 'USFYB2600900');
select tests.keep('rec_money', (select id from public.recordings where isrc = 'USFYB2600900'));
with imp as (
  insert into public.stat_imports (org_id, file_name, periods, status) values (tests.id('org'), 'money.csv', '{M1}', 'done') returning id
)
select tests.keep('imp_money', (select id from imp));
insert into public.track_stats (org_id, import_id, reporting_period, month, isrc, recording_id, artist_id, platform, country, delivery, units, revenue)
values
  (tests.id('org'), tests.id('imp_money'), 'M1', '2026-01-01', 'USFYB2600900', tests.id('rec_money'), tests.id('artist_b'), 'Spotify', 'JM', 'streaming', 10000, 30.000000),
  (tests.id('org'), tests.id('imp_money'), 'M1', '2026-02-01', 'USFYB2600900', tests.id('rec_money'), tests.id('artist_b'), 'Spotify', 'US', 'streaming', 20000, 70.000000),
  (tests.id('org'), tests.id('imp_money'), 'M1', '2026-04-01', 'USFYB2600900', tests.id('rec_money'), tests.id('artist_b'), 'Apple Music', 'US', 'streaming', 5000, 50.000000);

-- -----------------------------------------------------------------------------
-- 1. Deals
-- -----------------------------------------------------------------------------
select tests.login('A');
set role authenticated;
select tests.throws($$select public.create_royalty_statement(tests.id('artist_b'), '2026-01-01', '2026-03-01')$$,
  'royalty share first', 'a statement needs a deal');
insert into public.artist_deals (org_id, artist_id, royalty_percent) values (tests.id('org'), tests.id('artist_b'), 50);

select tests.login('M');
select tests.eq((select royalty_percent from public.artist_deals where artist_id = tests.id('artist_b')), 50.00::numeric,
  'the manager reads the deal');
select tests.eq(tests.rows($$update public.artist_deals set royalty_percent = 90$$), 0::bigint, 'but can''t change it');
select tests.login('B');
select tests.eq((select count(*) from public.artist_deals), 1::bigint, 'the artist reads their own deal');
select tests.login('C');
select tests.eq((select count(*) from public.artist_deals), 0::bigint, 'another artist doesn''t');
select tests.login('S');
select tests.eq((select count(*) from public.artist_deals), 0::bigint, 'nor does the street team');

-- -----------------------------------------------------------------------------
-- 2. The ledger
-- -----------------------------------------------------------------------------
select tests.login('A');
with ins as (
  insert into public.ledger_entries (org_id, artist_id, kind, category, description, occurred_on, currency, amount_minor, recoupable)
  values (tests.id('org'), tests.id('artist_b'), 'expense', 'video', 'Music video', '2026-01-10', 'USD', 2000, true)
  returning id, base_minor, fx_rate
)
select tests.keep('exp_video', (select id from ins));
select tests.eq((select base_minor from public.ledger_entries where id = tests.id('exp_video')), 2000::bigint,
  'a base-currency entry counts at face value');
select tests.throws($$insert into public.ledger_entries (org_id, artist_id, kind, description, currency, amount_minor)
                      values (tests.id('org'), tests.id('artist_b'), 'expense', 'Studio in Kingston', 'JMD', 1500000)$$,
  'needs the exchange rate', 'another currency needs its rate');
insert into public.ledger_entries (org_id, artist_id, kind, category, description, occurred_on, currency, amount_minor,
                                   fx_rate, fx_date, fx_source, recoupable)
values (tests.id('org'), tests.id('artist_b'), 'expense', 'recording', 'Studio in Kingston', '2026-02-05', 'JMD', 156000,
        0.0064102564, '2026-02-05', 'Bank of Jamaica', true);
select tests.eq((select base_minor from public.ledger_entries where description = 'Studio in Kingston'), 1000::bigint,
  'and is converted at the locked rate');
select tests.throws($$update public.ledger_entries set amount_minor = 1 where id = tests.id('exp_video')$$,
  null, 'nobody edits a ledger row');
select tests.throws($$delete from public.ledger_entries where id = tests.id('exp_video')$$,
  null, 'or deletes one');
reset role;
select tests.throws($$update public.ledger_entries set amount_minor = 1 where id = tests.id('exp_video')$$,
  'can''t be changed', 'not even the database owner');
select tests.login('A');
set role authenticated;
select tests.throws($$insert into public.ledger_entries (org_id, kind, description, currency, amount_minor, recoupable)
                      values (tests.id('org'), 'income', 'Gig', 'USD', 100, true)$$,
  'check constraint', 'only an artist''s costs can be recoupable');
select tests.throws($$insert into public.ledger_entries (org_id, artist_id, kind, description, currency, amount_minor)
                      values (tests.id('org'), tests.id('artist_b'), 'payout', 'Sneaky payout', 'USD', 100)$$,
  'row-level security', 'payouts only go through a statement');

-- A wrong entry is reversed, not deleted.
with ins as (
  insert into public.ledger_entries (org_id, artist_id, kind, description, currency, amount_minor, recoupable)
  values (tests.id('org'), tests.id('artist_b'), 'expense', 'Typo: 50000', 'USD', 5000000, true) returning id
)
select tests.keep('exp_typo', (select id from ins));
insert into public.ledger_entries (org_id, kind, description, reverses)
values (tests.id('org'), 'reversal', 'Wrong amount', tests.id('exp_typo'));
select tests.eq((select amount_minor from public.ledger_entries where reverses = tests.id('exp_typo')), 5000000::bigint,
  'a reversal copies the entry it cancels');
select tests.eq((select count(*) from public.ledger_effective where id = tests.id('exp_typo')), 0::bigint,
  'and neither counts any more');
select tests.throws($$insert into public.ledger_entries (org_id, kind, description, reverses)
                      values (tests.id('org'), 'reversal', 'Again', tests.id('exp_typo'))$$,
  'duplicate key', 'an entry is reversed once');

select tests.login('M');
select tests.eq((select count(*) from public.ledger_entries where artist_id = tests.id('artist_b')), 4::bigint,
  'the manager sees their artist''s entries');
select tests.throws($$insert into public.ledger_entries (org_id, artist_id, kind, description, currency, amount_minor)
                      values (tests.id('org'), tests.id('artist_b'), 'expense', 'Manager entry', 'USD', 100)$$,
  'row-level security', 'but only admins write to the books');
select tests.login('B');
select tests.eq((select count(*) from public.ledger_entries), 0::bigint, 'artists don''t see the ledger');
select tests.login('L');
select tests.eq((select count(*) from public.ledger_entries where artist_id = tests.id('artist_b')), 4::bigint,
  'compliance does');
select tests.login('O');
select tests.eq((select count(*) from public.ledger_entries), 0::bigint, 'another label sees nothing');

-- -----------------------------------------------------------------------------
-- 3. Statements and recoupment
-- Q1: earnings $100, artist 50% = $50, costs $30 -> recoup $30, pay $20.
-- -----------------------------------------------------------------------------
select tests.login('M');
select tests.throws($$select public.create_royalty_statement(tests.id('artist_b'), '2026-01-01', '2026-03-01')$$,
  'only a label admin', 'managers don''t make statements');
select tests.login('A');
select tests.keep('st1', public.create_royalty_statement(tests.id('artist_b'), '2026-01-15', '2026-03-01'));
select tests.eq((select period_start from public.royalty_statements where id = tests.id('st1')), '2026-01-01'::date,
  'periods snap to whole months');
select tests.eq((select earnings_minor from public.royalty_statements where id = tests.id('st1')), 10000::bigint,
  'earnings come from the distributor numbers');
select tests.eq((select artist_share_minor from public.royalty_statements where id = tests.id('st1')), 5000::bigint,
  'the artist gets their deal share');
select tests.eq((select recouped_minor from public.royalty_statements where id = tests.id('st1')), 3000::bigint,
  'costs are recouped first');
select tests.eq((select payable_minor from public.royalty_statements where id = tests.id('st1')), 2000::bigint,
  'and the rest is payable');
select tests.eq((select jsonb_array_length(costs) from public.royalty_statements where id = tests.id('st1')), 2,
  'the statement lists the period''s costs');
select tests.throws($$select public.create_royalty_statement(tests.id('artist_b'), '2026-03-01', '2026-05-01')$$,
  'already has a statement', 'periods can''t overlap');

select tests.login('B');
select tests.eq((select count(*) from public.royalty_statements), 0::bigint, 'the artist doesn''t see drafts');
select tests.login('M');
select tests.eq((select count(*) from public.royalty_statements), 1::bigint, 'the manager does');

-- A new cost after the draft: approval refuses until the draft is refreshed.
select tests.login('A');
insert into public.ledger_entries (org_id, artist_id, kind, category, description, occurred_on, currency, amount_minor, recoupable)
values (tests.id('org'), tests.id('artist_b'), 'advance', 'advance', 'Advance', '2026-03-20', 'USD', 1500, true);
select tests.throws($$select public.approve_royalty_statement(tests.id('st1'))$$, 'numbers changed',
  'approving a stale draft is refused');
select public.refresh_royalty_statement(tests.id('st1'));
select tests.eq((select payable_minor from public.royalty_statements where id = tests.id('st1')), 500::bigint,
  'refreshed: $45 recouped, $5 payable');
select tests.eq(public.approve_royalty_statement(tests.id('st1')), 1, 'the statement is approved and numbered');
select tests.throws($$update public.royalty_statements set payable_minor = 99999 where id = tests.id('st1')$$,
  'permission denied', 'an approved statement''s figures can''t be edited');
select tests.eq(tests.rows($$delete from public.royalty_statements where id = tests.id('st1')$$), 0::bigint,
  'or deleted');
select tests.lives($$update public.royalty_statements set note = 'Sent by email' where id = tests.id('st1')$$,
  'a note can still be added');

select tests.login('B');
select tests.eq((select payable_minor from public.royalty_statements), 500::bigint, 'the artist now sees it');
select tests.login('C');
select tests.eq((select count(*) from public.royalty_statements), 0::bigint, 'another artist doesn''t');

-- Q2 (April): $50 earnings -> $25 share, nothing left to recoup, all payable.
select tests.login('A');
select tests.keep('st2', public.create_royalty_statement(tests.id('artist_b'), '2026-04-01', '2026-06-01'));
select tests.eq((select opening_unrecouped_minor from public.royalty_statements where id = tests.id('st2')), 0::bigint,
  'what was recouped before carries over');
select tests.eq((select payable_minor from public.royalty_statements where id = tests.id('st2')), 2500::bigint,
  'so the whole share is payable');
select tests.lives($$delete from public.royalty_statements where id = tests.id('st2')$$, 'a draft can be deleted');

-- -----------------------------------------------------------------------------
-- 4. Payouts and voiding
-- -----------------------------------------------------------------------------
select tests.throws($$select public.record_payout(tests.id('st1'), 600)$$, 'more than is still owed',
  'you can''t pay more than is owed');
select tests.keep('pay1', public.record_payout(tests.id('st1'), 500, '2026-04-10', 'Lynk 123'));
select tests.eq((select owed_minor from public.artist_balances(tests.id('org')) where artist_id = tests.id('artist_b')), 0::bigint,
  'once paid, nothing is owed');
select tests.eq((select unrecouped_minor from public.artist_balances(tests.id('org')) where artist_id = tests.id('artist_b')), 0::bigint,
  'and everything is recouped');
select tests.throws($$select public.void_royalty_statement(tests.id('st1'), 'Wrong rate')$$, 'reverse those payouts',
  'a paid statement can''t be voided');
insert into public.ledger_entries (org_id, kind, description, reverses)
values (tests.id('org'), 'reversal', 'Payout bounced', tests.id('pay1'));
select tests.throws($$select public.void_royalty_statement(tests.id('st1'), '')$$, 'say why', 'voiding needs a reason');
select tests.lives($$select public.void_royalty_statement(tests.id('st1'), 'Wrong rate')$$, 'once reversed, it can be voided');
select tests.eq((select unrecouped_minor from public.artist_balances(tests.id('org')) where artist_id = tests.id('artist_b')), 4500::bigint,
  'and its recoupment no longer counts');
select tests.login('M');
select tests.throws($$select public.record_payout(tests.id('st1'), 1)$$, 'only a label admin', 'managers don''t pay out');
reset role;

-- -----------------------------------------------------------------------------
-- 5. Client payments
-- -----------------------------------------------------------------------------
select tests.login('A');
set role authenticated;
with c as (insert into public.clients (org_id, name) values (tests.id('org'), 'Paying Client') returning id)
select tests.keep('client_pay', (select id from c));
with j as (insert into public.jobs (org_id, client_id, title, currency, deposit_percent)
           values (tests.id('org'), tests.id('client_pay'), 'Mix for pay', 'USD', 50) returning id)
select tests.keep('job_pay', (select id from j));
insert into public.job_lines (org_id, job_id, service, description, unit_price_cents)
values (tests.id('org'), tests.id('job_pay'), 'mixing', 'Mix', 20000);
update public.studio_settings set paypal_me = 'fybastudio' where org_id = tests.id('org');
insert into public.studio_settings (org_id, paypal_me) select tests.id('org'), 'fybastudio'
where not exists (select 1 from public.studio_settings where org_id = tests.id('org'));
select tests.throws($$update public.studio_settings set pay_link = 'http://pay.example' where org_id = tests.id('org')$$,
  'check constraint', 'pay links must be https');
reset role;
select tests.keep('tok_pay', (select client_token from public.jobs where id = tests.id('job_pay')));

select tests.login(null);
set role anon;
select tests.eq(public.client_payment_options(tests.id('tok_pay')), null::jsonb, 'nothing to pay before the quote goes out');
reset role;
select tests.login('A');
set role authenticated;
select public.send_quote(tests.id('job_pay'));
reset role;
select tests.login(null);
set role anon;
select tests.eq((public.client_payment_options(tests.id('tok_pay')) ->> 'due_cents')::bigint, 10000::bigint,
  'the deposit is due first');
select tests.eq(public.client_payment_options(tests.id('tok_pay')) ->> 'paypal_me', 'fybastudio', 'with the PayPal handle');
select tests.throws($$select public.client_report_payment(tests.id('tok_pay'), 10000, 'paypal', 'TX1', '')$$,
  'type the name', 'a payer name is needed');
select tests.lives($$select public.client_report_payment(tests.id('tok_pay'), 10000, 'paypal', 'TX1', 'Paying Client')$$,
  'the client reports a payment');
select tests.throws($$select public.client_report_payment(gen_random_uuid(), 10000, 'paypal', 'TX1', 'X')$$,
  'isn''t taking payments', 'a made-up link can''t');
select tests.throws($$select * from public.payment_claims$$, 'permission denied', 'nobody signed out reads claims');
select tests.eq(jsonb_array_length(public.client_payment_options(tests.id('tok_pay')) -> 'pending'), 1,
  'the client sees it waiting');
reset role;

select tests.eq((select paid_cents from public.job_money where job_id = tests.id('job_pay')), 0::bigint,
  'a reported payment isn''t money yet');
select tests.keep('claim1', (select id from public.payment_claims where job_id = tests.id('job_pay')));
select tests.login('L');
set role authenticated;
select tests.eq((select count(*) from public.payment_claims), 1::bigint, 'compliance sees claims');
select tests.throws($$select public.confirm_payment_claim(tests.id('claim1'))$$, 'only a label admin', 'but can''t confirm them');
select tests.login('A');
select tests.lives($$select public.confirm_payment_claim(tests.id('claim1'))$$, 'the admin confirms it');
select tests.eq((select kind || ':' || amount_cents || ':' || method from public.job_payments where job_id = tests.id('job_pay')),
  'deposit:10000:paypal', 'and it lands as the deposit');
select tests.throws($$select public.reject_payment_claim(tests.id('claim1'), 'x')$$, 'already dealt', 'a claim is decided once');
reset role;

-- -----------------------------------------------------------------------------
-- 6. History
-- -----------------------------------------------------------------------------
select tests.ok((select count(*) from public.audit_log where table_name in ('ledger_entries', 'royalty_statements', 'payment_claims')) >= 10,
  'money is in the change history');
select tests.eq(private.verify_audit_chain(tests.id('org')), null::bigint, 'the change history still verifies');

select tests.finish();

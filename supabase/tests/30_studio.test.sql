-- =============================================================================
-- Phase 2 studio desk tests. Runs after 10_foundation and 20_catalog and reuses
-- their harness and cast (A admin, B and C artists, M manager, S street team,
-- L compliance, O outsider with their own label).
-- =============================================================================
set client_min_messages = notice;

-- -----------------------------------------------------------------------------
-- 1. A sets up the desk and quotes a mix
-- -----------------------------------------------------------------------------
select tests.login('A');
set role authenticated;

select tests.lives($$insert into public.studio_settings (org_id, business_name, default_currency, payment_instructions, terms, invoice_start)
  values (tests.id('org'), 'Fyba Glass Music', 'USD', 'Bank transfer or PayPal', '50% deposit books the session.', 1001)$$,
  'an admin saves the studio settings');

with ins as (
  insert into public.rates (org_id, service, name, unit, currency, price_cents, floor_cents)
  values (tests.id('org'), 'mixing', 'Mix', 'song', 'USD', 15000, 10000) returning id
)
select tests.keep('rate_mix', (select id from ins));
with ins as (
  insert into public.rates (org_id, service, name, unit, currency, price_cents, floor_cents)
  values (tests.id('org'), 'mastering', 'Master', 'song', 'USD', 5000, 4000) returning id
)
select tests.keep('rate_master', (select id from ins));
select tests.throws($$insert into public.rates (org_id, service, name, currency, price_cents, floor_cents)
  values (tests.id('org'), 'feature', 'Verse', 'USD', 10000, 20000)$$,
  'check constraint', 'a floor above the price is refused');

with ins as (
  insert into public.clients (org_id, name, email, phone, instagram)
  values (tests.id('org'), '  Ricky Bless ', ' Ricky@Example.COM ', '+1 876 555 0100', 'https://www.instagram.com/rickybless/')
  returning id
)
select tests.keep('client1', (select id from ins));
select tests.eq((select name || '|' || email || '|' || instagram from public.clients where id = tests.id('client1')),
  'Ricky Bless|ricky@example.com|rickybless', 'client names, emails and Instagram handles are cleaned up');

with ins as (
  insert into public.jobs (org_id, client_id, title, source, request, currency, deposit_percent, revisions_included, notes)
  values (tests.id('org'), tests.id('client1'), 'Mix and master: Bad Fi Real', 'whatsapp',
          'Need a mix and master by Friday', 'USD', 50, 2, 'Private: he paid late last time')
  returning id
)
select tests.keep('job1', (select id from ins));
select tests.eq((select stage::text from public.jobs where id = tests.id('job1')), 'inquiry', 'a new job starts as an inquiry');

insert into public.job_lines (org_id, job_id, position, service, description, quantity, unit, unit_price_cents, floor_cents, rate_id)
values
  (tests.id('org'), tests.id('job1'), 1, 'mixing', 'Mix', 1, 'song', 15000, 10000, tests.id('rate_mix')),
  (tests.id('org'), tests.id('job1'), 2, 'mastering', 'Master', 1, 'song', 5000, 4000, tests.id('rate_master'));

select tests.eq((select total_cents || '/' || floor_cents || '/' || deposit_cents || '/' || balance_cents
                 from public.job_money where job_id = tests.id('job1')),
  '20000/14000/10000/20000', 'totals, floor, deposit and balance add up');

update public.job_lines set unit_price_cents = 3000 where job_id = tests.id('job1') and service = 'mastering';
select tests.eq((select lines_below_floor from public.job_money where job_id = tests.id('job1')), 1,
  'a line priced under its floor is flagged');
update public.job_lines set unit_price_cents = 5000 where job_id = tests.id('job1') and service = 'mastering';

update public.jobs set discount_cents = 7000 where id = tests.id('job1');
select tests.throws($$select public.send_quote(tests.id('job1'))$$, 'under your floor',
  'a quote under the floor is refused unless confirmed');
select tests.eq((select stage::text from public.jobs where id = tests.id('job1')), 'inquiry', 'and stays unsent');
update public.jobs set discount_cents = 2000 where id = tests.id('job1');
select tests.lives($$select public.send_quote(tests.id('job1'))$$, 'a quote at or above the floor goes out');
select tests.ok((select stage = 'quoted' and quote_sent_at is not null and quote_valid_until = current_date + 14
                 from public.jobs where id = tests.id('job1')),
  'sending marks it quoted, stamps it and sets how long it is valid');

-- A second job, still an inquiry, with a draft line.
with ins as (
  insert into public.jobs (org_id, client_id, title, currency) values (tests.id('org'), tests.id('client1'), 'Beat for next single', 'USD')
  returning id
)
select tests.keep('job2', (select id from ins));
insert into public.job_lines (org_id, job_id, service, description, unit_price_cents)
values (tests.id('org'), tests.id('job2'), 'production', 'Custom beat', 40000);

-- A third job whose quote has already run out.
with ins as (
  insert into public.jobs (org_id, client_id, title, currency, quote_valid_until)
  values (tests.id('org'), tests.id('client1'), 'Old quote', 'USD', current_date - 1)
  returning id
)
select tests.keep('job3', (select id from ins));
insert into public.job_lines (org_id, job_id, service, description, unit_price_cents)
values (tests.id('org'), tests.id('job3'), 'mixing', 'Mix', 15000);
select tests.lives($$select public.send_quote(tests.id('job3'), true)$$, 'a confirmed send works too');

-- A fourth job sent under the floor on purpose (a favour for a friend).
with ins as (
  insert into public.jobs (org_id, client_id, title, currency) values (tests.id('org'), tests.id('client1'), 'Favour', 'USD')
  returning id
)
select tests.keep('job4', (select id from ins));
insert into public.job_lines (org_id, job_id, service, description, unit_price_cents, floor_cents)
values (tests.id('org'), tests.id('job4'), 'mixing', 'Mix', 5000, 10000);
select tests.lives($$select public.send_quote(tests.id('job4'), true)$$, 'an admin can deliberately quote under the floor');

select tests.keep('token1', (select client_token from public.jobs where id = tests.id('job1')));
select tests.keep('token2', (select client_token from public.jobs where id = tests.id('job2')));
select tests.keep('token3', (select client_token from public.jobs where id = tests.id('job3')));
select tests.keep('key1', (select preview_key from public.jobs where id = tests.id('job1')));
select tests.keep('key2', (select preview_key from public.jobs where id = tests.id('job2')));

-- -----------------------------------------------------------------------------
-- 2. Nobody else on the label sees the desk; compliance only reads it
-- -----------------------------------------------------------------------------
select tests.login('M');
select tests.eq((select count(*) from public.jobs) + (select count(*) from public.clients)
                + (select count(*) from public.rates) + (select count(*) from public.job_money), 0::bigint,
  'an artist manager sees no jobs, clients, prices or money');
select tests.throws($$insert into public.clients (org_id, name) values (tests.id('org'), 'Sneaky')$$,
  'row-level security', 'and can''t add clients');
select tests.throws($$select public.send_quote(tests.id('job1'))$$, 'only a label admin', 'or send quotes');
select tests.throws($$select public.issue_invoice(tests.id('job1'))$$, 'only a label admin', 'or issue invoices');
select tests.throws($$select public.reset_client_link(tests.id('job1'))$$, 'only a label admin', 'or reset client links');

select tests.login('B');
select tests.eq((select count(*) from public.jobs) + (select count(*) from public.clients), 0::bigint,
  'a signed artist sees none of it');
select tests.login('S');
select tests.eq((select count(*) from public.jobs) + (select count(*) from public.job_lines), 0::bigint,
  'nor does the street team');
select tests.login('O');
select tests.eq((select count(*) from public.jobs) + (select count(*) from public.studio_settings), 0::bigint,
  'nor another label''s admin');
select tests.throws($$select public.send_quote(tests.id('job1'))$$, 'only a label admin',
  'and they can''t act on this label''s jobs');

select tests.login('L');
select tests.eq((select count(*) from public.jobs where org_id = tests.id('org')), 4::bigint, 'compliance reads every job');
select tests.eq(tests.rows($$update public.jobs set title = 'x' where id = tests.id('job1')$$), 0::bigint,
  'but can''t change one');
select tests.throws($$insert into public.job_payments (org_id, job_id, amount_cents) values (tests.id('org'), tests.id('job1'), 100)$$,
  'row-level security', 'or record money');

-- -----------------------------------------------------------------------------
-- 3. The client link, signed out
-- -----------------------------------------------------------------------------
select tests.login(null);
set role anon;

select tests.throws($$select count(*) from public.jobs$$, 'permission denied', 'signed-out visitors can''t read jobs directly');
select tests.eq(public.client_job(gen_random_uuid()), null::jsonb, 'a made-up link shows nothing');
select tests.eq(public.client_job(tests.id('token1')) #>> '{job,title}', 'Mix and master: Bad Fi Real',
  'the link shows the client their job');
select tests.eq(jsonb_array_length(public.client_job(tests.id('token1')) -> 'lines'), 2, 'with its quote lines');
select tests.eq(public.client_job(tests.id('token1')) #>> '{money,total_cents}', '18000', 'and the total after discount');
select tests.ok(position('floor' in public.client_job(tests.id('token1'))::text) = 0
                and position('paid late' in public.client_job(tests.id('token1'))::text) = 0
                and position('ricky@example.com' in public.client_job(tests.id('token1'))::text) = 0
                and position('Need a mix' in public.client_job(tests.id('token1'))::text) = 0,
  'but never floor prices, private notes, contact details or the original request');
select tests.eq(jsonb_array_length(public.client_job(tests.id('token2')) -> 'lines'), 0,
  'a quote that hasn''t been sent shows no prices');
select tests.eq(public.client_job(tests.id('token2')) -> 'money', 'null'::jsonb, 'and no money');

select tests.throws($$select public.client_accept_quote(tests.id('token1'), '  ')$$, 'type your name',
  'accepting needs a name');
select tests.lives($$select public.client_accept_quote(tests.id('token1'), 'Ricky')$$, 'the client accepts the quote');
select tests.eq(public.client_job(tests.id('token1')) #>> '{job,stage}', 'booked', 'which books the job');
select tests.eq(public.client_job(tests.id('token1')) #>> '{job,accepted_name}', 'Ricky', 'under the name they typed');
select tests.lives($$select public.client_accept_quote(tests.id('token1'), 'Ricky again')$$, 'accepting twice is harmless');
select tests.throws($$select public.client_accept_quote(tests.id('token2'), 'Ricky')$$, 'isn''t open',
  'an unsent quote can''t be accepted');
select tests.throws($$select public.client_accept_quote(tests.id('token3'), 'Ricky')$$, 'expired',
  'nor an expired one');
select tests.throws($$select public.client_accept_quote(gen_random_uuid(), 'Ricky')$$, 'doesn''t work anymore',
  'nor one behind a made-up link');
select tests.throws($$select public.send_quote(tests.id('job1'))$$, 'permission denied',
  'signed-out visitors can''t call studio functions');

-- -----------------------------------------------------------------------------
-- 4. Sessions and delivered versions
-- -----------------------------------------------------------------------------
reset role;
select tests.login('A');
set role authenticated;

select tests.lives($$insert into public.job_sessions (org_id, job_id, kind, starts_at, ends_at, place)
  values (tests.id('org'), tests.id('job2'), 'production', now() + interval '1 day', now() + interval '1 day 3 hours', 'Studio A')$$,
  'an admin books a session');
select tests.eq((select stage::text from public.jobs where id = tests.id('job2')), 'booked', 'booking moves an inquiry to booked');
select tests.throws($$insert into public.job_sessions (org_id, job_id, starts_at, ends_at)
  values (tests.id('org'), tests.id('job2'), now(), now() - interval '1 hour')$$,
  'check constraint', 'a session can''t end before it starts');

with ins as (
  insert into public.job_versions (org_id, job_id, title, kind, note, preview_path, preview_seconds, full_url)
  values (tests.id('org'), tests.id('job1'), 'Mix v1', 'mix', 'First pass',
          tests.id('key1') || '/v1.mp3', 201.5, 'https://drive.example.com/full-v1')
  returning id
)
select tests.keep('v1', (select id from ins));
select tests.eq((select number from public.job_versions where id = tests.id('v1')), 1, 'versions are numbered from 1');
select tests.eq((select stage::text from public.jobs where id = tests.id('job1')), 'delivered',
  'delivering a version moves the job to delivered');
select tests.throws($$insert into public.job_versions (org_id, job_id, title, preview_path)
  values (tests.id('org'), tests.id('job1'), 'Wrong folder', tests.id('key2') || '/x.mp3')$$,
  'different job', 'a preview must live in its own job''s folder');
select tests.throws($$insert into public.job_versions (org_id, job_id, title, full_url)
  values (tests.id('org'), tests.id('job1'), 'Insecure', 'http://example.com/file')$$,
  'check constraint', 'full-quality links must be https');

update public.job_versions set feedback = 'More bass in the hook' where id = tests.id('v1');
select tests.ok((select feedback_from = 'studio' and feedback_at is not null from public.job_versions where id = tests.id('v1')),
  'notes the studio records are stamped as the studio''s');

with ins as (
  insert into public.job_versions (org_id, job_id, title, kind, preview_path, full_url)
  values (tests.id('org'), tests.id('job1'), 'Mix v2', 'mix', tests.id('key1') || '/v2.mp3', 'https://drive.example.com/full-v2')
  returning id
)
select tests.keep('v2', (select id from ins));
select tests.eq((select number from public.job_versions where id = tests.id('v2')), 2, 'the next version is number 2');

reset role;
select tests.login(null);
set role anon;
select tests.eq(public.client_job(tests.id('token1')) #>> '{versions,0,number}', '2', 'the client sees the newest version first');
select tests.ok((select bool_and(v ->> 'full_url' is null) and bool_or((v ->> 'has_full')::boolean)
                 from jsonb_array_elements(public.client_job(tests.id('token1')) -> 'versions') v),
  'full-quality links stay hidden before payment, though the client knows they exist');
select tests.throws(format($$select public.client_send_feedback(%L, %L, 'x')$$, tests.id('token1'), tests.id('v1')),
  'newer version', 'notes go on the newest version only');
select tests.throws(format($$select public.client_send_feedback(%L, %L, '  ')$$, tests.id('token1'), tests.id('v2')),
  'write what', 'empty notes are refused');
select tests.throws(format($$select public.client_send_feedback(%L, %L, 'x')$$, tests.id('token2'), tests.id('v2')),
  'isn''t part of this job', 'a link only reaches its own job''s versions');
select tests.lives(format($$select public.client_send_feedback(%L, %L, 'Vocals up a touch')$$, tests.id('token1'), tests.id('v2')),
  'the client asks for changes');
select tests.eq(public.client_job(tests.id('token1')) #>> '{job,revisions_used}', '2', 'each version with notes uses a revision round');
select tests.lives(format($$select public.client_approve_version(%L, %L)$$, tests.id('token1'), tests.id('v2')),
  'the client signs off');
select tests.throws(format($$select public.client_send_feedback(%L, %L, 'One more thing')$$, tests.id('token1'), tests.id('v2')),
  'already signed off', 'notes after sign-off are refused');

reset role;
select tests.login('A');
set role authenticated;
select tests.eq((select feedback_from from public.job_versions where id = tests.id('v2')), 'client',
  'notes from the link are marked as the client''s');
select tests.eq((select signed_off from public.job_money where job_id = tests.id('job1')), true, 'the job shows as signed off');

-- -----------------------------------------------------------------------------
-- 5. Money: payments unlock the files
-- -----------------------------------------------------------------------------
select tests.lives($$insert into public.job_payments (org_id, job_id, kind, amount_cents, method, reference)
  values (tests.id('org'), tests.id('job1'), 'deposit', 9000, 'paypal', 'PP-1')$$, 'a deposit is recorded');
select tests.eq((select balance_cents from public.job_money where job_id = tests.id('job1')), 9000::bigint, 'the balance drops');
select tests.throws($$insert into public.job_payments (org_id, job_id, amount_cents) values (tests.id('org'), tests.id('job1'), 0)$$,
  'check constraint', 'a payment of nothing is refused');

reset role;
select tests.login(null);
set role anon;
select tests.eq(public.client_job(tests.id('token1')) #>> '{job,unlocked}', 'false', 'files stay locked while money is owed');

reset role;
select tests.login('A');
set role authenticated;
insert into public.job_payments (org_id, job_id, amount_cents, method) values (tests.id('org'), tests.id('job1'), 9000, 'bank_transfer');
select tests.eq((select balance_cents from public.job_money where job_id = tests.id('job1')), 0::bigint, 'paid in full');

reset role;
select tests.login(null);
set role anon;
select tests.eq(public.client_job(tests.id('token1')) #>> '{job,unlocked}', 'true', 'paying in full unlocks the files');
select tests.eq((select count(*) from jsonb_array_elements(public.client_job(tests.id('token1')) -> 'versions') v
                 where v ->> 'full_url' like 'https://drive.example.com/%'), 2::bigint,
  'and shows the full-quality links');

reset role;
select tests.login('A');
set role authenticated;
insert into public.job_payments (org_id, job_id, kind, amount_cents, method) values (tests.id('org'), tests.id('job1'), 'refund', 1000, 'paypal');
select tests.eq((select balance_cents from public.job_money where job_id = tests.id('job1')), 1000::bigint, 'a refund counts against what''s paid');
reset role;
select tests.login(null);
set role anon;
select tests.eq(public.client_job(tests.id('token1')) #>> '{job,unlocked}', 'false', 'and locks the files again');

reset role;
select tests.login('A');
set role authenticated;
update public.jobs set unlock_files = true where id = tests.id('job1');
reset role;
select tests.login(null);
set role anon;
select tests.eq(public.client_job(tests.id('token1')) #>> '{job,unlocked}', 'true', 'an admin can release files before payment');

reset role;
select tests.login('A');
set role authenticated;
select tests.eq(public.issue_invoice(tests.id('job1')), 1001, 'the first invoice number follows the studio settings');
select tests.eq(public.issue_invoice(tests.id('job1')), 1001, 'issuing again keeps the same number');
select tests.eq(public.issue_invoice(tests.id('job2')), 1002, 'the next job gets the next number');
select tests.eq(public.client_job(tests.id('token1')) #>> '{job,invoice}', 'INV-1001', 'the client sees the invoice number');
select tests.throws($$delete from public.jobs where id = tests.id('job1')$$, 'foreign key',
  'a job with payments can''t be deleted');
select tests.throws($$delete from public.clients where id = tests.id('client1')$$, 'foreign key',
  'nor a client with jobs');

update public.jobs set stage = 'done' where id = tests.id('job1');
select tests.ok((select closed_at is not null from public.jobs where id = tests.id('job1')), 'closing a job stamps when');
reset role;
select tests.login(null);
set role anon;
select tests.throws(format($$select public.client_send_feedback(%L, %L, 'Late note')$$, tests.id('token1'), tests.id('v2')),
  'closed', 'a closed job takes no more notes');

-- -----------------------------------------------------------------------------
-- 6. Resetting the link cuts off the old one
-- -----------------------------------------------------------------------------
reset role;
select tests.login('A');
set role authenticated;
select tests.keep('token1b', public.reset_client_link(tests.id('job1')));
reset role;
select tests.login(null);
set role anon;
select tests.eq(public.client_job(tests.id('token1')), null::jsonb, 'the old link stops working');
select tests.eq(public.client_job(tests.id('token1b')) #>> '{job,title}', 'Mix and master: Bad Fi Real', 'the new one works');

-- -----------------------------------------------------------------------------
-- 7. Preview files: only the label admin writes into a job's folder
-- -----------------------------------------------------------------------------
reset role;
select tests.eq((select public from storage.buckets where id = 'previews'), true, 'the previews bucket exists and plays by link');

select tests.login('A');
set role authenticated;
select tests.lives(format($$insert into storage.objects (bucket_id, name) values ('previews', '%s/v1.mp3')$$, tests.id('key1')),
  'an admin uploads a preview into the job''s folder');
select tests.throws(format($$insert into storage.objects (bucket_id, name) values ('previews', '%s/x.mp3')$$, gen_random_uuid()),
  'row-level security', 'but not into a folder that isn''t a job');

select tests.login('M');
select tests.throws(format($$insert into storage.objects (bucket_id, name) values ('previews', '%s/m.mp3')$$, tests.id('key1')),
  'row-level security', 'a manager can''t upload previews');
select tests.eq((select count(*) from storage.objects where bucket_id = 'previews'), 0::bigint, 'or list them');

reset role;
select tests.login(null);
set role anon;
select tests.throws(format($$insert into storage.objects (bucket_id, name) values ('previews', '%s/a.mp3')$$, tests.id('key1')),
  'row-level security', 'signed-out visitors can''t upload');
select tests.eq((select count(*) from storage.objects where bucket_id = 'previews'), 0::bigint, 'or list the bucket');

-- -----------------------------------------------------------------------------
-- 8. Everything lands in the change history
-- -----------------------------------------------------------------------------
reset role;
select tests.ok((select count(*) from public.audit_log
                 where org_id = tests.id('org')
                   and table_name in ('jobs', 'job_lines', 'job_versions', 'job_payments', 'rates', 'clients')) >= 15,
  'studio changes are written to the change history');
select tests.ok(exists (select 1 from public.audit_log
                        where table_name = 'job_versions' and actor_id is null and new_data ->> 'feedback_from' = 'client'),
  'including what clients did through their link');
select tests.eq(private.verify_audit_chain(tests.id('org')), null::bigint, 'the change history still verifies');

select tests.finish();

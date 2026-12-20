-- =============================================================================
-- Connecting accounts and email to fans. Cast as in 10_foundation:
-- A admin, B and C artists, M manager of B, S street team, L compliance,
-- O outsider. 99_posting_missions made B's Instagram account (ig_b).
-- =============================================================================
set client_min_messages = notice;

-- -----------------------------------------------------------------------------
-- 1. Connecting through the platform's sign-in
-- -----------------------------------------------------------------------------
select tests.login('M');
set role authenticated;
update public.social_accounts set kind = 'meme', monetization = 'working_on_it' where id = tests.id('ig_b');
select tests.eq((select kind || '/' || monetization from public.social_accounts where id = tests.id('ig_b')), 'meme/working_on_it',
  'the manager says what kind of page it is and where monetization stands');
with a as (insert into public.social_accounts (org_id, artist_id, platform, handle) values (tests.id('org'), tests.id('artist_b'), 'discord', 'B Street Team') returning id)
select tests.keep('dc_b', (select id from a));
select tests.throws($$update public.social_accounts set external_name = 'Fake' where id = tests.id('ig_b')$$, 'permission denied',
  'only the sign-in sets the connected name');

create temp table st (state text);
grant all on st to authenticated, anon;
insert into st select public.connect_begin(tests.id('ig_b'));
select tests.ok((select char_length(state) from st) = 64, 'starting a sign-in gives a one-time state');

select tests.login('B');
select tests.throws($$select public.connect_begin(tests.id('ig_b'))$$, 'Only a label admin', 'the artist can''t start one for a managed account');
select tests.login('C');
select tests.throws($$select public.connect_begin(tests.id('ig_b'))$$, 'Only a label admin', 'nor can another artist');

reset role;
set role anon;
select set_config('request.jwt.claims', '', false);
select tests.throws($$select public.connect_finish('nope', 'instagram', '1', 'x', 'enc', null, null, null)$$, 'expired',
  'a made-up state does nothing');
select tests.throws($$select public.connect_finish((select state from st), 'tiktok', '1', 'x', 'enc', null, null, null)$$, 'expired',
  'a state works only for its own platform');
select tests.ok(public.connect_finish((select state from st), 'instagram', '178414', 'artistb', 'enc:abc', 'enc:def',
  now() + interval '60 days', 'instagram_basic') = tests.id('ig_b'), 'the worker finishes the sign-in with the state');
select tests.throws($$select public.connect_finish((select state from st), 'instagram', '1', 'x', 'enc', null, null, null)$$, 'expired',
  'and the state works once');
reset role;
select tests.eq((select connection || '/' || external_name from public.social_accounts where id = tests.id('ig_b')), 'connected/artistb',
  'the account shows as connected, with its name');
select tests.eq((select token_enc from private.account_tokens where account_id = tests.id('ig_b')), 'enc:abc', 'the access is kept privately');

select tests.login('M');
set role authenticated;
select tests.throws($$select * from private.account_tokens$$, 'permission denied', 'nobody in the app can read tokens');
select tests.throws($$select * from private.connect_states$$, 'permission denied', 'or pending sign-ins');

-- an old state no longer works
reset role;
insert into private.connect_states (state_hash, account_id, platform, user_id, created_at)
values (encode(sha256(convert_to('oldstate', 'UTF8')), 'hex'), tests.id('dc_b'), 'discord', tests.uid('M'), now() - interval '20 minutes');
set role anon;
select tests.throws($$select public.connect_finish('oldstate', 'discord', '1', 'x', 'enc', null, null, null)$$, 'expired',
  'a sign-in left for 15 minutes expires');

reset role;
select tests.login('O');
set role authenticated;
select tests.throws($$select public.disconnect_account(tests.id('ig_b'))$$, 'Only a label admin', 'another label can''t disconnect it');
select tests.login('M');
select public.disconnect_account(tests.id('ig_b'));
reset role;
select tests.eq((select connection from public.social_accounts where id = tests.id('ig_b')), 'not_connected', 'disconnecting marks it unconnected');
select tests.eq((select count(*) from private.account_tokens where account_id = tests.id('ig_b')), 0::bigint, 'and throws the access away');

select tests.login('M');
set role authenticated;
with a as (insert into public.social_accounts (org_id, artist_id, platform, handle) values (tests.id('org'), tests.id('artist_b'), 'whatsapp_channel', 'B updates') returning id)
select tests.keep('wa_b', (select id from a));
select tests.throws($$select public.connect_begin(tests.id('wa_b'))$$, 'WhatsApp', 'WhatsApp Channels stay one-tap');

-- -----------------------------------------------------------------------------
-- 2. Email to fans
-- -----------------------------------------------------------------------------
reset role;
create temp table base as
  select count(*) filter (where true)::int as all_fans, count(*) filter (where country = 'GB')::int as gb
  from public.fans where artist_id = tests.id('artist_b') and unsubscribed_at is null;
grant select on base to authenticated, anon;
insert into public.fans (org_id, artist_id, email, name, country, consent_text) values
  (tests.id('org'), tests.id('artist_b'), 'fan1@test.local', 'Fan One', 'GB', 'Yes, email me'),
  (tests.id('org'), tests.id('artist_b'), 'fan2@test.local', 'Fan Two', 'JP', 'Yes, email me'),
  (tests.id('org'), tests.id('artist_b'), 'fan3@test.local', null, 'GB', 'Yes, email me');
update public.fans set unsubscribed_at = now() where email = 'fan3@test.local';

select tests.login('M');
set role authenticated;
select tests.eq(public.blast_audience(tests.id('artist_b'), '{}'), (select all_fans + 2 from base), 'a blast reaches fans who haven''t left');
select tests.eq(public.blast_audience(tests.id('artist_b'), '{GB}'), (select gb + 1 from base), 'and can be kept to some countries');
with b as (insert into public.fan_blasts (org_id, artist_id, subject, body) values (tests.id('org'), tests.id('artist_b'), 'Out Friday', 'New song Friday.') returning id)
select tests.keep('blast1', (select id from b));
select tests.throws($$insert into public.fan_blasts (org_id, artist_id, subject, body, status) values (tests.id('org'), tests.id('artist_b'), 'x', 'y', 'sent')$$,
  'permission denied', 'nobody writes a blast as already sent');

select tests.login('C');
select tests.eq(public.blast_audience(tests.id('artist_b'), '{}'), 0, 'another artist can''t count them');
select tests.throws($$select * from public.blast_claim(tests.id('blast1'))$$, 'Only a label admin', 'or send the blast');
select tests.login('S');
select tests.eq((select count(*) from public.fan_blasts), 0::bigint, 'the street team doesn''t see blasts');

select tests.login('A');
select public.set_crisis(tests.id('org'), true, 'Leak');
select tests.login('M');
select tests.throws($$select * from public.blast_claim(tests.id('blast1'))$$, 'Crisis mode', 'the crisis switch stops blasts');
select tests.login('A');
select public.set_crisis(tests.id('org'), false);

select tests.login('M');
select tests.eq((select count(*)::int from public.blast_claim(tests.id('blast1'))), (select all_fans + 2 from base), 'sending hands over the list once');
select tests.throws($$select * from public.blast_claim(tests.id('blast1'))$$, 'already gone out', 'so it can''t go out twice');
select tests.eq(tests.rows($$update public.fan_blasts set subject = 'Changed' where id = tests.id('blast1')$$), 0::bigint, 'or be changed');
select public.blast_finish(tests.id('blast1'), 2, 0, null);
select tests.eq((select status || '/' || sent_count from public.fan_blasts where id = tests.id('blast1')), 'sent/2', 'the result is kept');

reset role;
create temp table tok (t uuid);
grant all on tok to anon;
insert into tok select unsub_token from public.fans where email = 'fan1@test.local';
set role anon;
select set_config('request.jwt.claims', '', false);
select tests.eq(public.fan_unsubscribe((select t from tok)), 'Artist B', 'a fan leaves with their own link, signed out');
select tests.eq(public.fan_unsubscribe(gen_random_uuid()), null::text, 'a made-up link does nothing');
select tests.login('M');
set role authenticated;
select tests.eq(public.blast_audience(tests.id('artist_b'), '{}'), (select all_fans + 1 from base), 'and drops off the next blast');
reset role;

select tests.ok(private.verify_audit_chain(tests.id('org')) is null, 'the change history still verifies');
select tests.finish();

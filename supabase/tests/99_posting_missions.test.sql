-- =============================================================================
-- Phase 4 posting queue and Phase 9 missions. Cast as in 10_foundation:
-- A admin, B and C artists, M manager of B, S street team, L compliance,
-- O outsider.
-- =============================================================================
set client_min_messages = notice;

-- -----------------------------------------------------------------------------
-- 1. Accounts and a post, approved by a person
-- -----------------------------------------------------------------------------
select tests.login('M');
set role authenticated;
with a as (insert into public.social_accounts (org_id, artist_id, platform, handle) values (tests.id('org'), tests.id('artist_b'), 'instagram', 'artistb') returning id)
select tests.keep('ig_b', (select id from a));
select tests.eq((select connection from public.social_accounts where id = tests.id('ig_b')), 'not_connected', 'accounts start unconnected');
select tests.throws($$update public.social_accounts set connection = 'connected' where id = tests.id('ig_b')$$, 'permission denied',
  'only the official sign-in marks an account connected');

with p as (
  insert into public.posts (org_id, artist_id, caption, account_ids, scheduled_at)
  values (tests.id('org'), tests.id('artist_b'), 'Hawt Of It out Friday', array[tests.id('ig_b')], now() + interval '1 day') returning id
)
select tests.keep('post1', (select id from p));
select tests.throws($$insert into public.posts (org_id, artist_id, caption, status) values (tests.id('org'), tests.id('artist_b'), 'x', 'posted')$$,
  'permission denied', 'nobody writes a post as already posted');
select tests.throws($$update public.posts set status = 'posted' where id = tests.id('post1')$$, 'permission denied', 'or marks one posted');
select public.approve_post(tests.id('post1'));
select tests.eq((select status from public.posts where id = tests.id('post1')), 'approved', 'the manager approves the post');
select tests.throws($$update public.posts set caption = 'Changed' where id = tests.id('post1')$$, 'can''t change', 'an approved post is frozen');
select public.unapprove_post(tests.id('post1'));
update public.posts set caption = 'Hawt Of It out Friday 🔥' where id = tests.id('post1');
select public.approve_post(tests.id('post1'));

with p as (insert into public.posts (org_id, artist_id, caption, account_ids, scheduled_at) values (tests.id('org'), tests.id('artist_b'), 'Late', array[tests.id('ig_b')], now() - interval '1 hour') returning id)
select tests.keep('post_late', (select id from p));
select tests.throws($$select public.approve_post(tests.id('post_late'))$$, 'in the future', 'a post needs a future time');
with p as (insert into public.posts (org_id, artist_id, caption, scheduled_at) values (tests.id('org'), tests.id('artist_b'), 'Nowhere', now() + interval '1 day') returning id)
select tests.keep('post_nowhere', (select id from p));
select tests.throws($$select public.approve_post(tests.id('post_nowhere'))$$, 'Pick where', 'and somewhere to go');

-- Due posts, the pause switch and the crisis switch
reset role;
alter table public.posts disable trigger posts_guard;
update public.posts set scheduled_at = now() - interval '1 minute' where id = tests.id('post1');
alter table public.posts enable trigger posts_guard;
select tests.eq((select count(*) from public.posts_due where id = tests.id('post1')), 1::bigint, 'a due approved post is ready to publish');
select tests.login('M');
set role authenticated;
select public.set_posting_paused(tests.id('org'), true);
reset role;
select tests.eq((select count(*) from public.posts_due), 0::bigint, 'pausing holds every post');
select tests.login('M');
set role authenticated;
select public.set_posting_paused(tests.id('org'), false);
select tests.login('A');
select public.set_crisis(tests.id('org'), true, 'Leak');
reset role;
select tests.eq((select count(*) from public.posts_due), 0::bigint, 'so does the crisis switch');
select tests.login('M');
set role authenticated;
select tests.throws($$select public.approve_post(tests.id('post_nowhere'))$$, 'Crisis mode', 'and nothing new is approved during it');
select tests.login('A');
select public.set_crisis(tests.id('org'), false);

select tests.login('B');
select tests.eq((select count(*) from public.posts where artist_id = tests.id('artist_b')), 3::bigint, 'the artist sees their posts');
select tests.throws($$select public.approve_post(tests.id('post_nowhere'))$$, 'Only a label admin', 'but doesn''t approve them');
select tests.login('C');
select tests.eq((select count(*) from public.posts), 0::bigint, 'another artist sees none');
select tests.login('S');
select tests.eq((select count(*) from public.posts), 0::bigint, 'nor does the street team');
select tests.login('O');
select tests.eq((select count(*) from public.posts) + (select count(*) from public.social_accounts), 0::bigint, 'nor another label');

-- -----------------------------------------------------------------------------
-- 2. Missions (S left the label in 10_foundation; the admin adds them back)
-- -----------------------------------------------------------------------------
select tests.login('A');
select public.add_member(tests.id('org'), 's@test.local', 'street_team');
select tests.login('M');
with m as (insert into public.missions (org_id, artist_id, title, points) values (tests.id('org'), tests.id('artist_b'), 'Request Hawt Of It on Zip FM', 20) returning id)
select tests.keep('mission1', (select id from m));
select tests.login('S');
select tests.eq((select count(*) from public.missions), 1::bigint, 'the street team sees missions');
with e as (insert into public.mission_entries (org_id, mission_id, proof_note) values (tests.id('org'), tests.id('mission1'), 'Called in at 4pm, they played it') returning id)
select tests.keep('entry_s', (select id from e));
select tests.throws($$insert into public.missions (org_id, title) values (tests.id('org'), 'My own')$$, 'row-level security', 'but can''t make them');
select tests.throws($$update public.mission_entries set status = 'approved' where id = tests.id('entry_s')$$, 'permission denied',
  'or approve their own entry');
select tests.login('B');
select tests.eq((select count(*) from public.mission_entries), 0::bigint, 'nobody sees someone else''s entry');
select tests.login('M');
select public.decide_mission_entry(tests.id('entry_s'), true);
select tests.eq((select points from public.mission_entries where id = tests.id('entry_s')), 20, 'approved entries earn the points');
select tests.eq((select points from public.mission_leaderboard(tests.id('org')) where user_id = tests.uid('S')), 20::bigint, 'and show on the leaderboard');
select tests.login('S');
select tests.eq(tests.rows($$update public.mission_entries set proof_note = 'edited' where id = tests.id('entry_s')$$), 0::bigint,
  'a decided entry can''t be edited');
reset role;

select tests.ok(private.verify_audit_chain(tests.id('org')) is null, 'the change history still verifies');
select tests.finish();

-- =============================================================================
-- Phase 8 network tests. Cast as in 10_foundation: A admin, B and C artists,
-- M manager of B, S street team, L compliance, O outsider.
-- =============================================================================
set client_min_messages = notice;

-- -----------------------------------------------------------------------------
-- 1. Contacts by hand and by QR
-- -----------------------------------------------------------------------------
select tests.login('M');
set role authenticated;

with c as (
  insert into public.contacts (org_id, name, kind, outlet, country, email, instagram)
  values (tests.id('org'), 'DJ Bounty', 'dj', 'Irie FM', 'jm', ' Bounty@Example.com ', '@djbounty') returning id
)
select tests.keep('dj1', (select id from c));
select tests.eq((select email || ' ' || country || ' ' || instagram from public.contacts where id = tests.id('dj1')),
  'bounty@example.com JM djbounty', 'contact details are tidied');
select tests.throws($$insert into public.contacts (org_id, name, source) values (tests.id('org'), 'Fake', 'qr')$$,
  'permission denied', 'nobody claims a QR sign-up by hand');
select tests.throws($$insert into public.contacts (org_id, name, email) values (tests.id('org'), 'Dup', 'BOUNTY@example.com')$$,
  'duplicate key', 'one contact per email');

with e as (insert into public.network_events (org_id, name, place) values (tests.id('org'), 'Sting showcase', 'Kingston') returning id)
select tests.keep('event1', (select id from e));
select tests.keep('event_tok', (select capture_token from public.network_events where id = tests.id('event1')));

select tests.login(null);
set role anon;
select tests.eq(public.event_card(tests.id('event_tok')) ->> 'event', 'Sting showcase', 'anyone with the QR sees the event');
select tests.throws($$select public.event_sign_up(tests.id('event_tok'), 'Selecta K', 'dj', 'Zip FM', 'k@zip.fm', null, null, false)$$,
  'Tick the box', 'signing up needs consent');
select tests.throws($$select public.event_sign_up(tests.id('event_tok'), 'Selecta K', 'dj', 'Zip FM', null, null, null, true)$$,
  'Leave an email', 'and a way to reach them');
select public.event_sign_up(tests.id('event_tok'), 'Selecta K', 'dj', 'Zip FM', 'K@Zip.fm', '+1 876 555 0100', '@selectak', true);
select public.event_sign_up(tests.id('event_tok'), 'Selecta K again', 'dj', null, 'k@zip.fm', null, null, true);
select tests.throws($$select count(*) from public.contacts$$, 'permission denied', 'but reads nothing');
reset role;
select tests.eq((select count(*) from public.contacts where org_id = tests.id('org') and email = 'k@zip.fm'), 1::bigint,
  'signing up twice keeps one contact');
select tests.ok((select consent_text like 'Fyba Records can contact me%' and source = 'qr' from public.contacts where email = 'k@zip.fm'),
  'the consent they agreed to is kept');

select tests.login('M');
set role authenticated;
update public.network_events set open = false where id = tests.id('event1');
select tests.login(null);
set role anon;
select tests.ok(public.event_card(tests.id('event_tok')) is null, 'a closed event shows nothing');
select tests.throws($$select public.event_sign_up(tests.id('event_tok'), 'Late', 'dj', null, 'late@x.com', null, null, true)$$,
  'closed', 'and takes no sign-ups');
reset role;

-- -----------------------------------------------------------------------------
-- 2. A DJ pack, one watermarked copy per recipient
-- -----------------------------------------------------------------------------
select tests.login('M');
set role authenticated;
with p as (insert into public.packs (org_id, title, kind) values (tests.id('org'), 'Hawt Of It DJ pack', 'dj_pack') returning id)
select tests.keep('pack1', (select id from p));
with t as (insert into public.pack_tracks (org_id, pack_id, title, position) values (tests.id('org'), tests.id('pack1'), 'Hawt Of It (Clean)', 1) returning id)
select tests.keep('track1', (select id from t));
with s as (insert into public.pack_sends (org_id, pack_id, contact_id, mark_code) values (tests.id('org'), tests.id('pack1'), tests.id('dj1'), 'K7Q2M9XD') returning id)
select tests.keep('send1', (select id from s));
select tests.keep('send_tok', (select token from public.pack_sends where id = tests.id('send1')));
select tests.keep('pkey', (select storage_key from public.packs where id = tests.id('pack1')));
insert into public.pack_files (org_id, send_id, track_id, path)
values (tests.id('org'), tests.id('send1'), tests.id('track1'), tests.id('pkey') || '/abc/hawt-clean.mp3');
select tests.throws($$insert into public.pack_sends (org_id, pack_id, contact_id, mark_code) values (tests.id('org'), tests.id('pack1'), tests.id('dj1'), 'BBBBBBBB')$$,
  'duplicate key', 'one copy per person per pack');
select tests.throws($$update public.pack_sends set downloads = 0 where id = tests.id('send1')$$, 'permission denied',
  'nobody edits the download count');
select tests.ok(private.can_write_pack(tests.id('pkey') || '/abc/x.mp3'), 'the manager can upload copies');

select tests.login(null);
set role anon;
select tests.eq(jsonb_array_length(public.pack_open(tests.id('send_tok')) -> 'tracks'), 1, 'the recipient sees their files');
select tests.ok(public.pack_open(tests.id('send_tok'))::text not like '%K7Q2M9XD%', 'but never their watermark code');
select tests.eq(public.pack_download(tests.id('send_tok'), tests.id('track1')), tests.id('pkey') || '/abc/hawt-clean.mp3', 'downloading gives the file');
select tests.throws($$select public.pack_download(tests.id('send_tok'), gen_random_uuid())$$, 'isn''t in this pack', 'and only theirs');
reset role;
select tests.eq((select downloads::text || '/' || opens::text from public.pack_sends where id = tests.id('send1')), '1/2', 'opens and downloads are counted');
select tests.eq((select count(*) from public.pack_downloads where send_id = tests.id('send1')), 1::bigint, 'each download is logged');

select tests.login('M');
set role authenticated;
update public.pack_sends set revoked_at = now() where id = tests.id('send1');
select tests.login(null);
set role anon;
select tests.ok(public.pack_open(tests.id('send_tok')) is null, 'a turned-off link shows nothing');
select tests.throws($$select public.pack_download(tests.id('send_tok'), tests.id('track1'))$$, 'turned off', 'and gives nothing');
reset role;

-- -----------------------------------------------------------------------------
-- 3. Who sees what
-- -----------------------------------------------------------------------------
select tests.login('L');
set role authenticated;
select tests.eq((select count(*) from public.contacts), 2::bigint, 'compliance reads the network');
select tests.eq(tests.rows($$update public.contacts set notes = 'x'$$), 0::bigint, 'but changes nothing');
select tests.login('B');
select tests.eq((select count(*) from public.contacts) + (select count(*) from public.packs), 0::bigint, 'artists don''t see the network');
select tests.login('S');
select tests.eq((select count(*) from public.contacts), 0::bigint, 'nor does the street team');
select tests.login('O');
select tests.eq((select count(*) from public.pack_sends), 0::bigint, 'nor another label');
select tests.ok(not private.can_write_pack(tests.id('pkey') || '/abc/x.mp3'), 'who can''t upload copies');
reset role;

select tests.ok(private.verify_audit_chain(tests.id('org')) is null, 'the change history still verifies');
select tests.finish();

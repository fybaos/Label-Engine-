-- =============================================================================
-- Phase 1 catalog tests. Runs after 10_foundation.test.sql and reuses its
-- harness and cast (A admin, B and C artists, M manager of Artist B and
-- Artist M, L compliance, O outsider with their own label).
-- =============================================================================
set client_min_messages = notice;

-- -----------------------------------------------------------------------------
-- 1. Manager M builds Artist B's catalog
-- -----------------------------------------------------------------------------
select tests.login('M');
set role authenticated;

with ins as (
  insert into public.releases (org_id, artist_id, title, release_type, upc, release_date, distributor)
  values (tests.id('org'), tests.id('artist_b'), 'Hawt Of It', 'single', '1-99502-35901-0', '2027-02-03', 'Symphonic')
  returning id
)
select tests.keep('rel_b', (select id from ins));
select tests.eq((select upc from public.releases where id = tests.id('rel_b')), '199502359010',
  'UPCs are cleaned up on the way in');
select tests.throws($$insert into public.releases (org_id, artist_id, title) values (tests.id('org'), tests.id('artist_c'), 'Not mine')$$,
  'row-level security', 'a manager cannot add releases for an artist they don''t manage');
select tests.throws($$insert into public.releases (org_id, artist_id, title, upc) values (tests.id('org'), tests.id('artist_b'), 'Bad', '12345')$$,
  'check constraint', 'a malformed UPC is refused');

with ins as (
  insert into public.works (org_id, artist_id, title, iswc)
  values (tests.id('org'), tests.id('artist_b'), 'Hawt Of It', 'T-123.456.789-0')
  returning id
)
select tests.keep('work_b', (select id from ins));
select tests.eq((select iswc from public.works where id = tests.id('work_b')), 'T1234567890',
  'ISWCs are cleaned up on the way in');

with ins as (
  insert into public.recordings (org_id, artist_id, work_id, title, isrc, explicit, duration_seconds)
  values (tests.id('org'), tests.id('artist_b'), tests.id('work_b'), 'Hawt Of It', 'us-abc-26-00001', true, 185)
  returning id
)
select tests.keep('rec_b', (select id from ins));
select tests.eq((select isrc from public.recordings where id = tests.id('rec_b')), 'USABC2600001',
  'ISRCs are cleaned up and upper-cased');
select tests.throws($$insert into public.recordings (org_id, artist_id, title, isrc) values (tests.id('org'), tests.id('artist_b'), 'Bad code', 'BAD')$$,
  'check constraint', 'a malformed ISRC is refused');
select tests.throws($$insert into public.recordings (org_id, artist_id, title, isrc) values (tests.id('org'), tests.id('artist_b'), 'Same code', 'USABC2600001')$$,
  'duplicate key', 'one ISRC belongs to one recording on a label');

select tests.lives($$insert into public.release_tracks (org_id, release_id, recording_id, track_number) values (tests.id('org'), tests.id('rel_b'), tests.id('rec_b'), 1)$$,
  'a manager puts a track on the release');
with ins as (
  insert into public.recordings (org_id, artist_id, work_id, title, version)
  values (tests.id('org'), tests.id('artist_b'), tests.id('work_b'), 'Hawt Of It', 'Clean')
  returning id
)
select tests.keep('rec_b_clean', (select id from ins));
select tests.throws($$insert into public.release_tracks (org_id, release_id, recording_id, track_number) values (tests.id('org'), tests.id('rel_b'), tests.id('rec_b_clean'), 1)$$,
  'duplicate key', 'two tracks cannot share a track number');

-- People behind the song
with ins as (
  insert into public.parties (org_id, name, ipi, pro) values (tests.id('org'), 'Writer One', '00123456789', 'BMI') returning id
)
select tests.keep('w1', (select id from ins));
with ins as (
  insert into public.parties (org_id, name, pro, country) values (tests.id('org'), 'Writer Two', 'JACAP', 'JM') returning id
)
select tests.keep('w2', (select id from ins));
with ins as (
  insert into public.parties (org_id, name, email) values (tests.id('org'), 'Producer One', ' Prod@Example.COM ') returning id
)
select tests.keep('p1', (select id from ins));
select tests.eq((select email from public.parties where id = tests.id('p1')), 'prod@example.com',
  'emails are trimmed and lower-cased');
select tests.throws($$insert into public.parties (org_id, name, pro) values (tests.id('org'), 'Wrong society', 'Spotify')$$,
  'check constraint', 'only known societies are accepted');
select tests.throws($$insert into public.parties (org_id, name, ipi) values (tests.id('org'), 'Bad IPI', '12AB')$$,
  'check constraint', 'a malformed IPI number is refused');

-- Splits
select tests.lives(format($$select public.save_work_writers(tests.id('work_b'), '[{"party_id":"%s","share":60},{"party_id":"%s","share":40,"role":"composer"}]'::jsonb)$$,
                          tests.id('w1'), tests.id('w2')),
  'a manager saves 60/40 splits');
select tests.eq((select sum(share) from public.work_writers where work_id = tests.id('work_b')), 100.00::numeric,
  'the splits add up to 100%');
select tests.throws(format($$select public.save_work_writers(tests.id('work_b'), '[{"party_id":"%s","share":70},{"party_id":"%s","share":40}]'::jsonb)$$,
                           tests.id('w1'), tests.id('w2')),
  'add up to 110%', 'splits over 100% are refused, with the total in the message');
select tests.eq((select count(*) from public.work_writers where work_id = tests.id('work_b')), 2::bigint,
  'a refused save leaves the old splits untouched');
select tests.throws($$insert into public.work_writers (org_id, work_id, party_id, share) values (tests.id('org'), tests.id('work_b'), tests.id('p1'), 5)$$,
  'can''t go over 100%', 'adding a writer can''t push a song past 100% either');

-- Credits and registrations
select tests.lives($$insert into public.credits (org_id, recording_id, party_id, role) values (tests.id('org'), tests.id('rec_b'), tests.id('p1'), 'producer')$$,
  'a manager credits the producer');
select tests.lives($$insert into public.registrations (org_id, work_id, society, status, reference, submitted_on) values (tests.id('org'), tests.id('work_b'), 'BMI', 'submitted', 'BMI-123', '2026-12-03')$$,
  'a manager logs the song''s BMI registration');
select tests.lives($$insert into public.registrations (org_id, recording_id, society, status, lod_on_file) values (tests.id('org'), tests.id('rec_b'), 'SoundExchange', 'prepared', true)$$,
  'a manager logs the recording''s SoundExchange registration and letter of direction');
select tests.throws($$insert into public.registrations (org_id, work_id, society) values (tests.id('org'), tests.id('work_b'), 'BMI')$$,
  'duplicate key', 'one registration per society per song');
select tests.throws($$insert into public.registrations (org_id, work_id, recording_id, society) values (tests.id('org'), tests.id('work_b'), tests.id('rec_b'), 'MLC')$$,
  'check constraint', 'a registration is for a song or a recording, not both');

-- -----------------------------------------------------------------------------
-- 2. An outsider's catalog never mixes with this one
-- -----------------------------------------------------------------------------
select tests.login('O');
select tests.keep('artist_o', public.create_artist(tests.id('org_o'), 'Other Act'));
with ins as (
  insert into public.recordings (org_id, artist_id, title) values (tests.id('org_o'), tests.id('artist_o'), 'Their song') returning id
)
select tests.keep('rec_o', (select id from ins));
select tests.eq((select count(*) from public.releases), 0::bigint, 'an outsider sees none of Fyba Records'' releases');
select tests.eq((select count(*) from public.parties), 0::bigint, 'or its people');

select tests.login('M');
select tests.throws($$insert into public.release_tracks (org_id, release_id, recording_id, track_number) values (tests.id('org'), tests.id('rel_b'), tests.id('rec_o'), 2)$$,
  'row-level security', 'another label''s recording can''t be put on this release');
select tests.throws($$insert into public.credits (org_id, recording_id, party_id, role) values (tests.id('org_o'), tests.id('rec_o'), tests.id('p1'), 'producer')$$,
  'row-level security', 'nobody credits people on another label''s recordings');

-- -----------------------------------------------------------------------------
-- 3. Artist B reads their catalog but the label edits it
-- -----------------------------------------------------------------------------
select tests.login('B');
select tests.eq((select count(*) from public.releases), 1::bigint, 'an artist sees their releases');
select tests.eq((select count(*) from public.work_writers), 2::bigint, 'and the splits on their songs');
select tests.eq((select count(*) from public.credits), 1::bigint, 'and their credits');
select tests.eq((select count(*) from public.registrations), 2::bigint, 'and where their music is registered');
select tests.eq((select count(*) from public.parties), 3::bigint, 'artists can look up the label''s writers and producers');
select tests.eq(tests.rows($$update public.releases set title = 'Renamed' where id = tests.id('rel_b')$$), 0::bigint,
  'an artist cannot edit release details');
select tests.throws($$insert into public.releases (org_id, artist_id, title) values (tests.id('org'), tests.id('artist_b'), 'Self-released')$$,
  'row-level security', 'or add releases');
select tests.throws(format($$select public.save_work_writers(tests.id('work_b'), '[{"party_id":"%s","share":100}]'::jsonb)$$, tests.id('w1')),
  'can''t change the writers', 'or change splits');
select tests.throws($$insert into public.parties (org_id, name) values (tests.id('org'), 'New writer')$$,
  'row-level security', 'or add people');
select tests.eq(tests.rows($$update public.registrations set status = 'accepted' where work_id = tests.id('work_b')$$), 0::bigint,
  'an artist cannot mark a registration accepted');
select tests.eq((select status::text from public.registrations where work_id = tests.id('work_b') and society = 'BMI'), 'submitted',
  'the registration keeps its real status');

-- -----------------------------------------------------------------------------
-- 4. Artist C sees nothing of Artist B's catalog
-- -----------------------------------------------------------------------------
select tests.login('C');
select tests.eq((select count(*) from public.releases), 0::bigint, 'another artist sees none of B''s releases');
select tests.eq((select count(*) from public.recordings), 0::bigint, 'or recordings');
select tests.eq((select count(*) from public.works), 0::bigint, 'or songs');
select tests.eq((select count(*) from public.work_writers), 0::bigint, 'or splits');
select tests.eq((select count(*) from public.registrations), 0::bigint, 'or registrations');
select tests.eq(tests.rows($$delete from public.release_tracks$$), 0::bigint, 'and cannot remove B''s tracks');

-- -----------------------------------------------------------------------------
-- 5. Compliance reads all; the admin keeps the catalog safe
-- -----------------------------------------------------------------------------
select tests.login('L');
select tests.eq((select count(*) from public.releases where org_id = tests.id('org')), 1::bigint, 'compliance sees every release');
select tests.eq(tests.rows($$update public.releases set title = 'x' where id = tests.id('rel_b')$$), 0::bigint,
  'compliance cannot edit the catalog');

select tests.login('A');
select tests.throws($$delete from public.artists where id = tests.id('artist_b')$$,
  'foreign key', 'an artist with releases can''t be deleted by accident');
select tests.eq(tests.rows($$delete from public.credits where recording_id = tests.id('rec_b')$$), 1::bigint,
  'admins can remove a credit');
select tests.ok((select count(*) from public.audit_log
                 where org_id = tests.id('org') and table_name in ('releases', 'recordings', 'work_writers', 'registrations')) >= 6,
  'catalog changes are written to the change history');

-- -----------------------------------------------------------------------------
-- 6. Signed out, and the history still verifies
-- -----------------------------------------------------------------------------
select tests.login(null);
set role anon;
select tests.throws($$select count(*) from public.releases$$, 'permission denied', 'signed-out visitors see no catalog');
select tests.throws($$select public.save_work_writers(gen_random_uuid(), '[]'::jsonb)$$, 'permission denied',
  'and can''t call the splits function');
reset role;
select tests.eq(private.verify_audit_chain(tests.id('org')), null::bigint, 'the change history still verifies');

select tests.finish();

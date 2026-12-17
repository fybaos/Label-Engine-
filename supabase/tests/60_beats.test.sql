-- =============================================================================
-- Phase 4 studio extras tests: beats, leases, exclusives, the producer tag.
-- Runs after the earlier files and reuses their harness and cast (A admin,
-- B and C artists, M manager, S street team, L compliance, O outsider).
-- =============================================================================
set client_min_messages = notice;

-- -----------------------------------------------------------------------------
-- 1. A adds a beat and sells a lease through a job
-- -----------------------------------------------------------------------------
select tests.login('A');
set role authenticated;

with ins as (
  insert into public.beats (org_id, title, bpm, musical_key, genre, currency, lease_price_cents, exclusive_price_cents)
  values (tests.id('org'), 'Sunset Riddim', 92, 'F#m', 'Dancehall', 'USD', 5000, 50000) returning id
)
select tests.keep('beat1', (select id from ins));
select tests.keep('beat1_key', (select preview_key from public.beats where id = tests.id('beat1')));

with ins as (
  insert into public.clients (org_id, name) values (tests.id('org'), 'Lease Buyer') returning id
)
select tests.keep('client_l', (select id from ins));
with ins as (
  insert into public.jobs (org_id, client_id, title, currency) values (tests.id('org'), tests.id('client_l'), 'Lease: Sunset Riddim', 'USD')
  returning id
)
select tests.keep('job_l', (select id from ins));
select tests.keep('token_l', (select client_token from public.jobs where id = tests.id('job_l')));
select tests.keep('token_other', (select client_token from public.jobs where id = tests.id('job2')));

with ins as (
  insert into public.beat_licences (org_id, beat_id, job_id, kind, licensee_name, artist_name, song_title, currency, price_cents,
                                    stream_limit, sales_limit, video_limit, credit_line)
  values (tests.id('org'), tests.id('beat1'), tests.id('job_l'), 'lease', '  Jane Brown ', 'J Wave', 'Island Love', 'USD', 5000,
          100000, 2000, 1, 'Prod. by Fyba')
  returning id
)
select tests.keep('lic_lease', (select id from ins));
select tests.eq((select licensee_name || '|' || status from public.beat_licences where id = tests.id('lic_lease')),
  'Jane Brown|draft', 'a new licence is a cleaned-up draft');

select tests.throws($$update public.beat_licences set status = 'signed' where id = tests.id('lic_lease')$$,
  'permission denied', 'status only moves through the licence functions');
select tests.throws($$update public.beat_licences set number = 7 where id = tests.id('lic_lease')$$,
  'permission denied', 'and nobody picks their own licence number');

select tests.eq(public.issue_licence(tests.id('lic_lease')), 1, 'issuing numbers the first licence 1');
select tests.eq(public.issue_licence(tests.id('lic_lease')), 1, 'issuing again changes nothing');
select tests.ok((select status = 'issued' and issued_at is not null from public.beat_licences where id = tests.id('lic_lease')),
  'and stamps it issued');
select tests.throws($$update public.beat_licences set price_cents = 1 where id = tests.id('lic_lease')$$,
  'can''t change', 'an issued licence''s terms are fixed');
select tests.throws($$delete from public.beat_licences where id = tests.id('lic_lease')$$,
  'void it instead', 'and it can''t be deleted');
select tests.eq((select sold_exclusive_at from public.beats where id = tests.id('beat1')), null::timestamptz,
  'a lease leaves the beat for sale');

-- -----------------------------------------------------------------------------
-- 2. The client reads and signs the lease through their link
-- -----------------------------------------------------------------------------
reset role;
select tests.login(null);
set role anon;
select tests.eq(jsonb_array_length(public.client_licences(tests.id('token_l'))), 1, 'the client sees their licence');
select tests.eq(public.client_licences(tests.id('token_l')) -> 0 ->> 'beat_title', 'Sunset Riddim', 'with the beat named');
select tests.eq(public.client_licences(gen_random_uuid()), '[]'::jsonb, 'a made-up link sees nothing');
select tests.throws($$select public.client_sign_licence(tests.id('token_l'), tests.id('lic_lease'), '  ')$$,
  'type your full name', 'signing needs a name');
select tests.throws($$select public.client_sign_licence(tests.id('token_other'), tests.id('lic_lease'), 'Jane Brown')$$,
  'isn''t part of this job', 'another job''s link can''t sign it');
select tests.lives($$select public.client_sign_licence(tests.id('token_l'), tests.id('lic_lease'), 'Jane Brown')$$,
  'the client signs');
select tests.eq(public.client_licences(tests.id('token_l')) -> 0 ->> 'status', 'signed', 'and the licence shows signed');
select tests.throws($$select count(*) from public.beat_licences$$, 'permission denied', 'visitors can''t read licences directly');
select tests.throws($$select public.issue_licence(tests.id('lic_lease'))$$, 'permission denied', 'or issue them');
reset role;

-- -----------------------------------------------------------------------------
-- 3. An exclusive closes the beat
-- -----------------------------------------------------------------------------
select tests.login('A');
set role authenticated;
with ins as (
  insert into public.jobs (org_id, client_id, title, currency) values (tests.id('org'), tests.id('client_l'), 'Exclusive: Sunset Riddim', 'USD')
  returning id
)
select tests.keep('job_x', (select id from ins));
with ins as (
  insert into public.beat_licences (org_id, beat_id, job_id, kind, licensee_name, currency, price_cents)
  values (tests.id('org'), tests.id('beat1'), tests.id('job_x'), 'exclusive', 'Big Artist Ltd', 'USD', 50000)
  returning id
)
select tests.keep('lic_x', (select id from ins));
with ins as (
  insert into public.beat_licences (org_id, beat_id, job_id, kind, licensee_name, currency, price_cents)
  values (tests.id('org'), tests.id('beat1'), tests.id('job_l'), 'lease', 'Late Leaser', 'USD', 5000)
  returning id
)
select tests.keep('lic_late', (select id from ins));

select tests.eq(public.issue_licence(tests.id('lic_x')), 2, 'the exclusive is issued as licence 2');
select tests.ok((select sold_exclusive_at is not null from public.beats where id = tests.id('beat1')), 'which marks the beat sold');
select tests.throws($$select public.issue_licence(tests.id('lic_late'))$$, 'sold exclusively',
  'a lease after the exclusive is refused');
select tests.eq((select status from public.beat_licences where id = tests.id('lic_lease')), 'signed',
  'the earlier lease stays valid');
reset role;
-- Prove the index directly: a second live exclusive on the same beat.
select tests.throws($$insert into public.beat_licences (org_id, beat_id, job_id, kind, licensee_name, currency, price_cents, status, issued_at, number)
  values (tests.id('org'), tests.id('beat1'), tests.id('job_x'), 'exclusive', 'Sneaky', 'USD', 1, 'issued', now(), 98)$$,
  'beat_licences_one_exclusive', 'the database never holds two live exclusives on one beat');

select tests.login('A');
set role authenticated;
select tests.throws($$select public.void_licence(tests.id('lic_x'), '')$$, 'say why', 'voiding needs a reason');
select tests.lives($$select public.void_licence(tests.id('lic_x'), 'Deal fell through')$$, 'the exclusive is voided');
select tests.ok((select sold_exclusive_at is null from public.beats where id = tests.id('beat1')), 'which frees the beat');
select tests.eq(public.issue_licence(tests.id('lic_late')), 3, 'so the waiting lease can go out');
select tests.throws($$select public.void_licence(gen_random_uuid(), 'x')$$,
  'only a label admin', 'voiding something that isn''t there is refused');
select tests.lives($$delete from public.beat_licences where status = 'draft'$$, 'drafts can be deleted');

-- -----------------------------------------------------------------------------
-- 4. Who sees beats and licences
-- -----------------------------------------------------------------------------
select tests.login('L');
select tests.eq((select count(*) from public.beat_licences), 3::bigint, 'compliance reads the licences');
select tests.eq(tests.rows($$update public.beats set title = 'x'$$), 0::bigint, 'but can''t change beats');
select tests.throws($$select public.issue_licence(tests.id('lic_lease'))$$, 'only a label admin', 'or issue licences');
select tests.login('M');
select tests.eq((select count(*) from public.beats) + (select count(*) from public.beat_licences), 0::bigint,
  'managers don''t see the beat store');
select tests.login('B');
select tests.eq((select count(*) from public.beats), 0::bigint, 'nor do artists');
select tests.login('O');
select tests.eq((select count(*) from public.beats) + (select count(*) from public.beat_licences), 0::bigint,
  'another label sees nothing');
select tests.throws($$insert into public.beats (org_id, title) values (tests.id('org'), 'Hijack')$$,
  'row-level security', 'or adds beats here');

-- -----------------------------------------------------------------------------
-- 5. Preview files: beat previews and the producer tag
-- -----------------------------------------------------------------------------
select tests.login('A');
insert into public.studio_settings (org_id) values (tests.id('org')) on conflict (org_id) do nothing;
select tests.keep('tag_key', (select tag_key from public.studio_settings where org_id = tests.id('org')));
select tests.lives(format($$insert into storage.objects (bucket_id, name) values ('previews', '%s/tag.mp3')$$, tests.id('tag_key')),
  'an admin uploads a producer tag');
select tests.lives(format($$update public.studio_settings set tag_path = '%s/tag.mp3' where org_id = tests.id('org')$$, tests.id('tag_key')),
  'and saves it as the tag');
select tests.throws(format($$update public.studio_settings set tag_path = '%s/tag.mp3' where org_id = tests.id('org')$$, gen_random_uuid()),
  'check constraint', 'the tag must sit in its own folder');
select tests.lives(format($$insert into storage.objects (bucket_id, name) values ('previews', '%s/beat.mp3')$$, tests.id('beat1_key')),
  'an admin uploads a beat preview');
select tests.lives(format($$update public.beats set preview_path = '%s/beat.mp3' where id = tests.id('beat1')$$, tests.id('beat1_key')),
  'and links it to the beat');
select tests.throws(format($$update public.beats set preview_path = '%s/beat.mp3' where id = tests.id('beat1')$$, tests.id('tag_key')),
  'check constraint', 'a beat''s preview must sit in its own folder');
select tests.login('L');
select tests.throws(format($$insert into storage.objects (bucket_id, name) values ('previews', '%s/x.mp3')$$, tests.id('beat1_key')),
  'row-level security', 'compliance can''t upload previews');

-- -----------------------------------------------------------------------------
-- 6. History
-- -----------------------------------------------------------------------------
reset role;
select tests.ok((select count(*) from public.audit_log where table_name in ('beats', 'beat_licences')) >= 8,
  'beats and licences are in the change history');
select tests.eq(private.verify_audit_chain(tests.id('org')), null::bigint, 'the change history still verifies');

select tests.finish();

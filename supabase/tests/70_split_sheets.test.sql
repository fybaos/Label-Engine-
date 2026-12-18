-- =============================================================================
-- Phase 5 split sheet tests. Reuses the harness and cast (A admin, B and C
-- artists, M manager of B, S street team, L compliance, O outsider) and the
-- writers w1, w2 and p1 from 20_catalog.
-- =============================================================================
set client_min_messages = notice;

-- -----------------------------------------------------------------------------
-- 1. M sends a split sheet for one of B's songs
-- -----------------------------------------------------------------------------
select tests.login('M');
set role authenticated;

with ins as (
  insert into public.works (org_id, artist_id, title) values (tests.id('org'), tests.id('artist_b'), 'Split Test Song') returning id
)
select tests.keep('work_s', (select id from ins));

select tests.throws($$select public.send_split_sheet(tests.id('work_s'))$$, 'add the songwriters',
  'a song with no writers can''t go out');
select public.save_work_writers(tests.id('work_s'),
  format('[{"party_id":"%s","share":50},{"party_id":"%s","share":30,"role":"composer"},{"party_id":"%s","share":10,"role":"lyricist"}]',
         tests.id('w1'), tests.id('w2'), tests.id('w2'))::jsonb);
select tests.throws($$select public.send_split_sheet(tests.id('work_s'))$$, 'add up to 90%',
  'shares must total exactly 100%');
select public.save_work_writers(tests.id('work_s'),
  format('[{"party_id":"%s","share":50},{"party_id":"%s","share":30,"role":"composer"},{"party_id":"%s","share":20,"role":"lyricist"}]',
         tests.id('w1'), tests.id('w2'), tests.id('w2'))::jsonb);

select tests.keep('sheet1', public.send_split_sheet(tests.id('work_s'), 'Please sign by Friday'));
select tests.eq((select status from public.split_sheets where id = tests.id('sheet1')), 'out', 'the sheet goes out');
select tests.eq((select count(*) from public.split_signatures where sheet_id = tests.id('sheet1')), 2::bigint,
  'one signature per writer, even with two roles');
select tests.eq((select share from public.split_signatures where sheet_id = tests.id('sheet1') and party_id = tests.id('w2')), 50.00::numeric,
  'a writer''s roles add up to their share');
select tests.ok((select fingerprint = encode(sha256(convert_to(snapshot::text, 'UTF8')), 'hex') from public.split_sheets where id = tests.id('sheet1')),
  'the fingerprint matches the frozen splits');
select tests.eq((select jsonb_array_length(snapshot -> 'writers') from public.split_sheets where id = tests.id('sheet1')), 3,
  'the snapshot holds every writer line');

select tests.throws($$select token from public.split_signatures$$, 'permission denied', 'nobody reads signing links directly');
select tests.throws($$update public.split_sheets set status = 'signed', completed_at = now()$$, 'permission denied',
  'or marks a sheet signed');
select tests.eq(jsonb_array_length(public.split_sheet_links(tests.id('sheet1'))), 2, 'the manager gets the signing links');
select tests.keep('tok_w1', ((public.split_sheet_links(tests.id('sheet1')) -> 0 ->> 'token'))::uuid);
select tests.keep('tok_w2', ((public.split_sheet_links(tests.id('sheet1')) -> 1 ->> 'token'))::uuid);

select tests.login('B');
select tests.eq((select count(*) from public.split_sheets where work_id = tests.id('work_s')), 1::bigint, 'the artist sees the sheet');
select tests.eq((select count(*) from public.split_signatures where sheet_id = tests.id('sheet1')), 2::bigint, 'and who''s signed');
select tests.throws($$select public.split_sheet_links(tests.id('sheet1'))$$, 'only whoever manages', 'but not the links');
select tests.throws($$select public.send_split_sheet(tests.id('work_s'))$$, 'only whoever manages', 'or send sheets');
select tests.login('C');
select tests.eq((select count(*) from public.split_sheets where work_id = tests.id('work_s')), 0::bigint, 'another artist sees nothing');
select tests.login('S');
select tests.eq((select count(*) from public.split_sheets) + (select count(*) from public.split_signatures), 0::bigint,
  'nor does the street team');
select tests.login('O');
select tests.eq((select count(*) from public.split_sheets), 0::bigint, 'nor another label');
reset role;

-- -----------------------------------------------------------------------------
-- 2. Writers sign from their links
-- -----------------------------------------------------------------------------
select tests.login(null);
set role anon;
select tests.eq(public.signer_sheet(gen_random_uuid()), null::jsonb, 'a made-up link sees nothing');
select tests.eq(public.signer_sheet(tests.id('tok_w1')) #>> '{sheet,snapshot,work,title}', 'Split Test Song', 'a writer sees the song');
select tests.eq(jsonb_array_length(public.signer_sheet(tests.id('tok_w1')) -> 'signers'), 2, 'and everyone signing');
select tests.ok(public.signer_sheet(tests.id('tok_w1'))::text not like '%token%', 'but no one''s link');
select tests.throws($$select public.sign_split_sheet(tests.id('tok_w1'), ' ')$$, 'type your full name', 'signing needs a name');
select tests.throws($$select public.decline_split_sheet(tests.id('tok_w2'), '')$$, 'say what''s wrong', 'declining needs a reason');
select tests.lives($$select public.decline_split_sheet(tests.id('tok_w2'), 'I wrote the hook, I''m 60')$$, 'a writer declines with a reason');
select tests.lives($$select public.sign_split_sheet(tests.id('tok_w1'), 'Writer One')$$, 'the other signs');
select tests.lives($$select public.sign_split_sheet(tests.id('tok_w1'), 'Someone Else')$$, 'signing twice changes nothing');
reset role;
select tests.eq((select signed_name from public.split_signatures where token = tests.id('tok_w1')), 'Writer One', 'the first signature stands');
select tests.ok((select viewed_at is not null from public.split_signatures where token = tests.id('tok_w1')), 'opening the link is recorded');
select tests.eq((select status from public.split_sheets where id = tests.id('sheet1')), 'out', 'the sheet waits for everyone');

-- -----------------------------------------------------------------------------
-- 3. The splits change: a new sheet replaces the open one
-- -----------------------------------------------------------------------------
select tests.login('M');
set role authenticated;
select public.save_work_writers(tests.id('work_s'),
  format('[{"party_id":"%s","share":40},{"party_id":"%s","share":60}]', tests.id('w1'), tests.id('w2'))::jsonb);
select tests.eq((select (snapshot -> 'writers' -> 0 ->> 'share')::numeric from public.split_sheets where id = tests.id('sheet1')), 50::numeric,
  'editing splits never changes a sheet that went out');
select tests.keep('sheet2', public.send_split_sheet(tests.id('work_s')));
select tests.eq((select status || '|' || void_reason from public.split_sheets where id = tests.id('sheet1')),
  'void|Replaced by a newer split sheet', 'sending a new sheet voids the open one');
select tests.keep('tok2_w1', ((public.split_sheet_links(tests.id('sheet2')) -> 1 ->> 'token'))::uuid);
select tests.keep('tok2_w2', ((public.split_sheet_links(tests.id('sheet2')) -> 0 ->> 'token'))::uuid);
reset role;

select tests.login(null);
set role anon;
select tests.throws($$select public.sign_split_sheet(tests.id('tok_w2'), 'Writer Two')$$, 'replaced or withdrawn',
  'an old link can''t be signed');
select tests.lives($$select public.sign_split_sheet(tests.id('tok2_w1'), 'Writer One')$$, 'writer one signs the new sheet');
select tests.lives($$select public.sign_split_sheet(tests.id('tok2_w2'), 'Writer Two')$$, 'and writer two');
select tests.eq(public.signer_sheet(tests.id('tok2_w2')) #>> '{sheet,status}', 'signed', 'once everyone signs, the sheet is signed');
select tests.throws($$select public.decline_split_sheet(tests.id('tok2_w2'), 'changed my mind')$$, 'isn''t open',
  'and can''t be declined afterwards');
reset role;
select tests.ok((select completed_at is not null from public.split_sheets where id = tests.id('sheet2')), 'with the time it was completed');

select tests.login('M');
set role authenticated;
select tests.throws($$select public.void_split_sheet(tests.id('sheet2'), '')$$, 'say why', 'voiding needs a reason');
select tests.login('L');
select tests.eq((select count(*) from public.split_sheets where work_id = tests.id('work_s')), 2::bigint, 'compliance reads every sheet');
select tests.throws($$select public.void_split_sheet(tests.id('sheet2'), 'x')$$, 'only whoever manages', 'but can''t void one');
reset role;

-- -----------------------------------------------------------------------------
-- 4. History
-- -----------------------------------------------------------------------------
select tests.ok((select count(*) from public.audit_log where table_name in ('split_sheets', 'split_signatures')) >= 8,
  'sheets and signatures are in the change history');
select tests.eq(private.verify_audit_chain(tests.id('org')), null::bigint, 'the change history still verifies');

select tests.finish();

-- =============================================================================
-- Phase 10 protection tests. Cast as in 10_foundation: A admin, B and C
-- artists, M manager of B, S street team, L compliance, O outsider. Uses the
-- DJ pack and send from 95_network.
-- =============================================================================
set client_min_messages = notice;

-- -----------------------------------------------------------------------------
-- 1. A takedown case with locked evidence
-- -----------------------------------------------------------------------------
select tests.login('M');
set role authenticated;

with c as (
  insert into public.takedown_cases (org_id, title, kind, platform, infringing_url)
  values (tests.id('org'), 'Hawt Of It leaked on YouTube', 'leak', 'youtube', 'https://www.youtube.com/watch?v=abc123') returning id
)
select tests.keep('case1', (select id from c));
insert into public.case_evidence (org_id, case_id, kind, url) values (tests.id('org'), tests.id('case1'), 'link', 'https://www.youtube.com/watch?v=abc123');
insert into public.case_evidence (org_id, case_id, kind, note) values (tests.id('org'), tests.id('case1'), 'note', 'Uploaded 2 days before release; 14k views.');
insert into public.case_evidence (org_id, case_id, kind, storage_path, file_name, file_sha256)
values (tests.id('org'), tests.id('case1'), 'file', tests.id('case1') || '/x/screenshot.png', 'screenshot.png', repeat('ab', 32));
select tests.eq((select count(*) from public.case_evidence where case_id = tests.id('case1')), 3::bigint, 'evidence goes in');
select tests.ok((select prev_hash is null from public.case_evidence where case_id = tests.id('case1') order by id limit 1), 'the first item starts the chain');
select tests.ok(public.verify_case_evidence(tests.id('case1')) is null, 'the chain verifies');
select tests.throws($$update public.case_evidence set note = 'changed' where case_id = tests.id('case1')$$, 'permission denied',
  'nobody edits evidence');
select tests.throws($$delete from public.case_evidence where case_id = tests.id('case1')$$, 'permission denied', 'or deletes it');
select tests.throws($$insert into public.case_evidence (org_id, case_id, kind, note, url) values (tests.id('org'), tests.id('case1'), 'note', 'x', 'https://a.b')$$,
  'check constraint', 'a note is just a note');
select tests.ok(private.can_add_evidence(tests.id('case1') || '/x/file.png'), 'the manager can upload evidence files');

update public.takedown_cases set status = 'notice_sent' where id = tests.id('case1');
select tests.ok((select notice_sent_at is not null from public.takedown_cases where id = tests.id('case1')), 'sending the notice is dated');
update public.takedown_cases set status = 'removed' where id = tests.id('case1');
select tests.ok((select resolved_at is not null from public.takedown_cases where id = tests.id('case1')), 'and so is the outcome');

-- Even the owner can't change evidence quietly; if they force it, the chain shows it.
reset role;
select tests.throws($$update public.case_evidence set note = 'forged' where case_id = tests.id('case1') and kind = 'note'$$,
  'can''t be changed', 'not even the database owner');
begin;
alter table public.case_evidence disable trigger case_evidence_locked;
update public.case_evidence set note = 'forged' where case_id = tests.id('case1') and kind = 'note';
select tests.login('M');
set role authenticated;
select public.verify_case_evidence(tests.id('case1')) is not null as broken \gset
rollback;
select tests.ok(:'broken'::boolean, 'a forced edit breaks the chain');

-- -----------------------------------------------------------------------------
-- 2. Who sees cases
-- -----------------------------------------------------------------------------
select tests.login('L');
set role authenticated;
select tests.eq((select count(*) from public.case_evidence), 3::bigint, 'compliance reads the evidence');
select tests.throws($$insert into public.case_evidence (org_id, case_id, kind, note) values (tests.id('org'), tests.id('case1'), 'note', 'x')$$,
  'row-level security', 'but adds none');
select tests.login('B');
select tests.eq((select count(*) from public.takedown_cases), 0::bigint, 'artists don''t see cases');
select tests.ok(not private.can_see_evidence(tests.id('case1') || '/x/screenshot.png'), 'or evidence files');
select tests.login('O');
select tests.eq((select count(*) from public.takedown_cases), 0::bigint, 'nor does another label');
select tests.throws($$select public.verify_case_evidence(tests.id('case1'))$$, 'isn''t yours', 'or check them');

-- -----------------------------------------------------------------------------
-- 3. The crisis switch
-- -----------------------------------------------------------------------------
select tests.login('M');
select tests.throws($$select public.set_crisis(tests.id('org'), true, 'Leak')$$, 'Only a label admin', 'managers can''t pull the switch');
select tests.login('A');
select tests.throws($$select public.set_crisis(tests.id('org'), true)$$, 'Say what', 'the switch needs a reason');

-- A fresh copy for C's DJ pack test: turn the earlier send back on.
reset role;
update public.pack_sends set revoked_at = null where id = tests.id('send1');
select tests.login('A');
set role authenticated;
select public.set_crisis(tests.id('org'), true, 'Album leaked');
select tests.ok((select crisis_on from public.org_controls where org_id = tests.id('org')), 'the switch is on');
select tests.login('B');
select tests.ok((select crisis_on from public.org_controls where org_id = tests.id('org')), 'everyone on the label sees it');
select tests.login(null);
set role anon;
select tests.ok(public.pack_open(tests.id('send_tok')) is null, 'pack links stop');
select tests.throws($$select public.pack_download(tests.id('send_tok'), tests.id('track1'))$$, 'turned off', 'and downloads too');
select tests.login('A');
set role authenticated;
select public.set_crisis(tests.id('org'), false);
select tests.login(null);
set role anon;
select tests.ok(public.pack_open(tests.id('send_tok')) is not null, 'switching it off brings them back');
reset role;

select tests.ok(private.verify_audit_chain(tests.id('org')) is null, 'the change history still verifies');
select tests.finish();

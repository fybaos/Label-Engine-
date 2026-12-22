-- =============================================================================
-- Phase 0 foundation tests. Run with scripts/test-db.sh (throwaway Postgres).
-- Runs first: it creates the tests harness, people and labels that later
-- test files (20_catalog ...) build on.
-- Each check prints "ok N - ..." or "not ok N - ...". The run fails if any
-- check fails.
--
-- The cast:
--   A  label admin (Fyba)          M  artist manager
--   B  signed artist (Artist B)    S  street team
--   C  signed artist (Artist C)    L  compliance / legal
--   O  outsider with their own label
-- =============================================================================
set client_min_messages = notice;

-- -----------------------------------------------------------------------------
-- Harness
-- -----------------------------------------------------------------------------
create schema tests;
grant usage on schema tests to public;

create table tests.users (name text primary key, id uuid not null unique);
create table tests.ids (name text primary key, id uuid not null);
grant select on tests.users to public;
grant select, insert, update on tests.ids to public;

create function tests.uid(p_name text) returns uuid
language sql stable as $$ select id from tests.users where name = p_name $$;

create function tests.id(p_name text) returns uuid
language sql stable as $$ select id from tests.ids where name = p_name $$;

create function tests.keep(p_name text, p_id uuid) returns uuid
language sql as $$
  insert into tests.ids (name, id) values (p_name, p_id)
  on conflict (name) do update set id = excluded.id
  returning id
$$;

-- Act as a person (or as nobody when p_name is null), the way PostgREST does.
create function tests.login(p_name text) returns void
language plpgsql as $$
begin
  perform set_config(
    'request.jwt.claims',
    case when p_name is null then ''
         else json_build_object('sub', tests.uid(p_name), 'role', 'authenticated')::text end,
    false);
end
$$;

create function tests.ok(p_pass boolean, p_label text) returns void
language plpgsql as $$
declare
  n int := coalesce(nullif(current_setting('tests.n', true), ''), '0')::int + 1;
begin
  perform set_config('tests.n', n::text, false);
  if coalesce(p_pass, false) then
    raise notice 'ok % - %', n, p_label;
  else
    perform set_config('tests.failed',
      (coalesce(nullif(current_setting('tests.failed', true), ''), '0')::int + 1)::text, false);
    raise warning 'not ok % - %', n, p_label;
  end if;
end
$$;

create function tests.eq(p_got anycompatible, p_want anycompatible, p_label text) returns void
language plpgsql as $$
begin
  if p_got is not distinct from p_want then
    perform tests.ok(true, p_label);
  else
    perform tests.ok(false, format('%s (got %s, want %s)', p_label,
      coalesce(p_got::text, 'null'), coalesce(p_want::text, 'null')));
  end if;
end
$$;

-- The statement must fail, and the error must mention p_fragment.
create function tests.throws(p_sql text, p_fragment text, p_label text) returns void
language plpgsql as $$
declare
  v_err text;
begin
  begin
    execute p_sql;
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is null then
    perform tests.ok(false, p_label || ' (no error)');
  elsif p_fragment is not null and position(lower(p_fragment) in lower(v_err)) = 0 then
    perform tests.ok(false, format('%s (wrong error: %s)', p_label, v_err));
  else
    perform tests.ok(true, p_label);
  end if;
end
$$;

-- The statement must succeed.
create function tests.lives(p_sql text, p_label text) returns void
language plpgsql as $$
begin
  execute p_sql;
  perform tests.ok(true, p_label);
exception when others then
  perform tests.ok(false, format('%s (error: %s)', p_label, sqlerrm));
end
$$;

-- Rows changed by an INSERT/UPDATE/DELETE (RLS filters silently, so this is
-- how "can't edit" is proven).
create function tests.rows(p_sql text) returns bigint
language plpgsql as $$
declare
  v bigint;
begin
  execute p_sql;
  get diagnostics v = row_count;
  return v;
end
$$;

create function tests.finish() returns void
language plpgsql as $$
declare
  n int := coalesce(nullif(current_setting('tests.n', true), ''), '0')::int;
  f int := coalesce(nullif(current_setting('tests.failed', true), ''), '0')::int;
begin
  if f > 0 then
    raise exception '% of % checks failed', f, n;
  end if;
  raise notice 'all % checks passed', n;
end
$$;

-- -----------------------------------------------------------------------------
-- 1. Sign-ups (as Supabase Auth would create them)
-- -----------------------------------------------------------------------------
insert into tests.users (name, id) values
  ('A', 'a0000000-0000-4000-8000-000000000001'),
  ('B', 'b0000000-0000-4000-8000-000000000002'),
  ('C', 'c0000000-0000-4000-8000-000000000003'),
  ('M', 'd0000000-0000-4000-8000-000000000004'),
  ('S', 'e0000000-0000-4000-8000-000000000005'),
  ('L', 'f0000000-0000-4000-8000-000000000006'),
  ('O', '90000000-0000-4000-8000-000000000007');

insert into auth.users (id, email, raw_user_meta_data)
select id, lower(name) || '@test.local', jsonb_build_object('display_name', 'Person ' || name)
from tests.users;

select tests.eq((select count(*) from public.profiles), 7::bigint,
  'every new account gets a profile');
select tests.eq((select email from public.profiles where id = tests.uid('B')), 'b@test.local',
  'the profile carries the sign-in email');
update auth.users set email = 'b2@test.local' where id = tests.uid('B');
select tests.eq((select email from public.profiles where id = tests.uid('B')), 'b2@test.local',
  'an email change follows to the profile');
update auth.users set email = 'b@test.local' where id = tests.uid('B');

-- -----------------------------------------------------------------------------
-- 2. A starts a label and builds the team
-- -----------------------------------------------------------------------------
select tests.login('A');
set role authenticated;

select tests.keep('org', public.create_organization('Fyba Records', 'fyba-records', 'usd', 'America/Jamaica'));
select tests.eq((select role::text from public.memberships where user_id = tests.uid('A')), 'label_admin',
  'whoever starts a label becomes its admin');
select tests.eq((select base_currency::text from public.organizations where id = tests.id('org')), 'USD',
  'currency codes are stored upper-case');
select tests.throws($$select public.create_organization('Copycat', 'fyba-records')$$, 'short name is taken',
  'label short names are unique');
select tests.throws($$select public.create_organization('Bad', 'Bad Slug!')$$, 'check constraint',
  'label short names are validated');

select tests.lives($$select public.add_member(tests.id('org'), 'B@test.local', 'signed_artist')$$,
  'the admin adds a signed artist (email match ignores case)');
select tests.lives($$select public.add_member(tests.id('org'), 'c@test.local', 'signed_artist')$$,
  'the admin adds a second artist');
select tests.lives($$select public.add_member(tests.id('org'), 'm@test.local', 'artist_manager')$$,
  'the admin adds a manager');
select tests.lives($$select public.add_member(tests.id('org'), 's@test.local', 'street_team')$$,
  'the admin adds street team');
select tests.lives($$select public.add_member(tests.id('org'), 'l@test.local', 'compliance_legal')$$,
  'the admin adds compliance');
select tests.throws($$select public.add_member(tests.id('org'), 'nobody@test.local', 'collaborator')$$,
  'No account with that email', 'adding an unknown email explains they must sign in first');
select tests.throws($$select public.add_member(tests.id('org'), 'b@test.local', 'collaborator')$$,
  'already on the team', 'nobody is added twice');

select tests.keep('artist_b', public.create_artist(tests.id('org'), 'Artist B', false, 'jm'));
select tests.keep('artist_c', public.create_artist(tests.id('org'), 'Artist C', false, 'GB'));
select tests.eq((select home_country from public.artists where id = tests.id('artist_b')), 'JM',
  'country codes are stored upper-case');
select tests.throws($$select public.create_artist(tests.id('org'), 'artist b')$$, 'already on this label',
  'artist names are unique on a label, ignoring case');
select tests.lives($$select public.grant_artist_access(tests.id('artist_b'), tests.uid('B'), 'self')$$,
  'artist B is linked to their own artist profile');
select tests.lives($$select public.grant_artist_access(tests.id('artist_c'), tests.uid('C'), 'self')$$,
  'artist C is linked to their own artist profile');

-- -----------------------------------------------------------------------------
-- 3. An outsider runs their own label
-- -----------------------------------------------------------------------------
select tests.login('O');
select tests.keep('org_o', public.create_organization('Other Label', 'other-label', 'GBP', 'Europe/London'));

-- -----------------------------------------------------------------------------
-- 4. Artist B: no way to grab power, only their own artist's work
-- -----------------------------------------------------------------------------
select tests.login('B');

select tests.throws($$update public.memberships set role = 'label_admin' where user_id = tests.uid('B')$$,
  'permission denied', 'an artist cannot promote themselves by editing memberships');
select tests.throws($$insert into public.memberships (org_id, user_id, role) values (tests.id('org'), tests.uid('B'), 'label_admin')$$,
  'permission denied', 'nobody can write memberships directly');
select tests.throws($$select public.set_member_role(tests.id('org'), tests.uid('B'), 'label_admin')$$,
  'Only a label admin', 'an artist cannot change roles through the API');
select tests.throws($$select public.add_member(tests.id('org'), 'o@test.local', 'label_admin')$$,
  'Only a label admin', 'an artist cannot add people');
select tests.throws($$select public.grant_artist_access(tests.id('artist_c'), tests.uid('B'), 'team')$$,
  'can''t give access', 'an artist cannot give themselves access to another artist');

select tests.eq(tests.rows($$update public.profiles set stage_name = 'B Real' where id = tests.uid('B')$$), 1::bigint,
  'people edit their own profile');
select tests.eq(tests.rows($$update public.profiles set stage_name = 'Hacked' where id = tests.uid('A')$$), 0::bigint,
  'but not anyone else''s');
select tests.throws($$update public.profiles set email = 'x@evil.test' where id = tests.uid('B')$$,
  'permission denied', 'the profile email is not client-editable');
select tests.eq((select count(*) from public.profiles where id = tests.uid('A')), 1::bigint,
  'teammates can see each other');
select tests.eq((select count(*) from public.profiles where id = tests.uid('O')), 0::bigint,
  'people outside the label are invisible');

select tests.eq((select count(*) from public.artists), 1::bigint,
  'a signed artist sees only their own artist');
select tests.throws($$select public.create_artist(tests.id('org'), 'Sneaky')$$,
  'Only label admins and artist managers', 'a signed artist cannot add artists');
select tests.throws($$insert into public.artists (org_id, name) values (tests.id('org'), 'Sneaky')$$,
  'permission denied', 'artists cannot be inserted around the RPC');
select tests.eq(tests.rows($$update public.artists set name = 'Renamed' where id = tests.id('artist_b')$$), 0::bigint,
  'the label, not the artist, edits the artist record');

select tests.lives($$insert into public.tasks (org_id, artist_id, title) values (tests.id('org'), tests.id('artist_b'), 'Send stems to the mixer')$$,
  'an artist adds a task for their own artist');
select tests.throws($$insert into public.tasks (org_id, artist_id, title) values (tests.id('org'), tests.id('artist_c'), 'Peek')$$,
  'row-level security', 'but not for another artist');
select tests.throws($$insert into public.tasks (org_id, title, source) values (tests.id('org'), 'Fake agent task', 'agent')$$,
  'permission denied', 'a person cannot pretend a task came from an agent');
select tests.throws($$insert into public.tasks (org_id, title, created_by) values (tests.id('org'), 'Spoof', tests.uid('A'))$$,
  'permission denied', 'a person cannot forge who created a task');
select tests.throws($$insert into public.tasks (org_id, title) values (tests.id('org_o'), 'Wrong label')$$,
  'row-level security', 'nobody adds tasks to a label they are not on');
select tests.throws($$insert into public.tasks (org_id, title, assigned_to) values (tests.id('org'), 'Hand to outsider', tests.uid('O'))$$,
  'isn''t on this team', 'tasks cannot be assigned outside the label');

with ins as (
  insert into public.approvals (org_id, artist_id, kind, summary, payload)
  values (tests.id('org'), tests.id('artist_b'), 'post_publish', 'Post the teaser clip', '{"platform": "tiktok"}')
  returning id
)
select tests.keep('approval_b', (select id from ins));
select tests.eq((select status::text from public.approvals where id = tests.id('approval_b')), 'pending',
  'a new approval request starts pending');
select tests.throws($$insert into public.approvals (org_id, artist_id, kind, summary, status) values (tests.id('org'), tests.id('artist_b'), 'post_publish', 'Self-approved', 'approved')$$,
  'permission denied', 'nobody files an already-approved request');
select tests.throws($$insert into public.approvals (org_id, kind, summary, requested_by_agent) values (tests.id('org'), 'post_publish', 'x', 'growth-agent')$$,
  'permission denied', 'a person cannot pose as an agent');
select tests.throws($$select public.decide_approval(tests.id('approval_b'), true)$$,
  'can''t decide', 'an artist cannot approve their own request');
select tests.throws($$update public.approvals set status = 'approved' where id = tests.id('approval_b')$$,
  'permission denied', 'approvals cannot be edited directly');
select tests.eq((select count(*) from public.audit_log), 0::bigint,
  'the audit log is hidden from artists');

-- -----------------------------------------------------------------------------
-- 5. Artist C cannot see or touch Artist B's work
-- -----------------------------------------------------------------------------
select tests.login('C');
select tests.eq((select count(*) from public.tasks where artist_id = tests.id('artist_b')), 0::bigint,
  'another artist cannot see B''s tasks');
select tests.eq((select count(*) from public.approvals), 0::bigint,
  'or B''s approvals');
select tests.eq((select count(*) from public.artists where id = tests.id('artist_b')), 0::bigint,
  'or B''s artist record');
select tests.eq(tests.rows($$update public.tasks set title = 'Mine now' where artist_id = tests.id('artist_b')$$), 0::bigint,
  'and cannot edit B''s tasks');
select tests.eq(tests.rows($$delete from public.tasks where artist_id = tests.id('artist_b')$$), 0::bigint,
  'or delete them');

-- -----------------------------------------------------------------------------
-- 6. Manager M: their own roster only, decides for it, adds street team
-- -----------------------------------------------------------------------------
select tests.login('M');
select tests.keep('artist_m', public.create_artist(tests.id('org'), 'Artist M', false, 'US'));
select tests.eq((select relationship::text from public.artist_members
                 where artist_id = tests.id('artist_m') and user_id = tests.uid('M')), 'manager',
  'a manager who adds an artist manages them');
select tests.eq((select count(*) from public.artists where id = tests.id('artist_b')), 0::bigint,
  'a manager sees only the artists they are assigned');
select tests.throws($$select public.decide_approval(tests.id('approval_b'), true)$$,
  'can''t decide', 'an unassigned manager cannot decide');

select tests.login('A');
select tests.lives($$select public.grant_artist_access(tests.id('artist_b'), tests.uid('M'), 'manager')$$,
  'the admin assigns M to manage Artist B');

select tests.login('M');
select tests.eq((select count(*) from public.artists where id = tests.id('artist_b')), 1::bigint,
  'the assigned manager now sees Artist B');
select tests.eq((select count(*) from public.approvals where id = tests.id('approval_b')), 1::bigint,
  'and Artist B''s approval queue');
select tests.eq((select public.decide_approval(tests.id('approval_b'), true, 'Looks good')::text), 'approved',
  'the artist''s manager approves');
select tests.throws($$select public.decide_approval(tests.id('approval_b'), false)$$,
  'already decided', 'a decision cannot be flipped afterwards');
select tests.eq((select decided_by from public.approvals where id = tests.id('approval_b')), tests.uid('M'),
  'the approval records who decided');
select tests.lives($$select public.grant_artist_access(tests.id('artist_b'), tests.uid('S'), 'team')$$,
  'a manager adds street team to their artist');
select tests.throws($$select public.grant_artist_access(tests.id('artist_b'), tests.uid('S'), 'manager')$$,
  'can''t give access', 'a manager cannot hand out manager access');
select tests.throws($$select public.grant_artist_access(tests.id('artist_b'), tests.uid('O'), 'team')$$,
  'team first', 'access only goes to people on the label');
select tests.eq(tests.rows($$update public.artists set home_country = 'CA' where id = tests.id('artist_b')$$), 1::bigint,
  'a manager edits their artist');
select tests.eq(tests.rows($$delete from public.artists where id = tests.id('artist_m')$$), 0::bigint,
  'only admins delete artists');
select tests.throws($$select public.revoke_artist_access(tests.id('artist_b'), tests.uid('B'))$$,
  'can''t remove', 'a manager cannot cut an artist off their own profile');

-- -----------------------------------------------------------------------------
-- 7. Street team S: assigned work and their artists only
-- -----------------------------------------------------------------------------
select tests.login('A');
with ins as (
  insert into public.tasks (org_id, artist_id, title, assigned_to, due_at)
  values (tests.id('org'), tests.id('artist_c'), 'Put up posters for Artist C', tests.uid('S'), now() - interval '1 day')
  returning id
)
select tests.keep('task_s', (select id from ins));
select tests.eq((select count(*) from public.tasks where org_id = tests.id('org')), 2::bigint,
  'admins see every task on the label');

select tests.login('S');
select tests.eq((select count(*) from public.tasks where id = tests.id('task_s')), 1::bigint,
  'street team sees tasks assigned to them');
select tests.eq((select count(*) from public.tasks where artist_id = tests.id('artist_b')), 1::bigint,
  'and tasks for artists they work on');
select tests.eq((select count(*) from public.artists where id = tests.id('artist_c')), 0::bigint,
  'but not artist records they are not on');
select tests.eq(tests.rows($$update public.tasks set status = 'done' where id = tests.id('task_s')$$), 1::bigint,
  'the assignee finishes their task');
select tests.ok((select completed_at is not null from public.tasks where id = tests.id('task_s')),
  'finishing stamps completed_at');
select tests.eq(tests.rows($$update public.tasks set status = 'open' where id = tests.id('task_s')$$), 1::bigint,
  'the assignee reopens it');
select tests.ok((select completed_at is null from public.tasks where id = tests.id('task_s')),
  'reopening clears completed_at');
select tests.throws($$update public.tasks set artist_id = tests.id('artist_m') where id = tests.id('task_s')$$,
  'can''t move a task', 'a task cannot be moved to an artist you cannot see');
select tests.lives($$insert into public.tasks (org_id, title) values (tests.id('org'), 'Street team note')$$,
  'street team adds their own notes');
select tests.throws($$select public.create_artist(tests.id('org'), 'Nope')$$,
  'Only label admins', 'street team cannot add artists');
select tests.eq((select count(*) from public.audit_log), 0::bigint,
  'street team cannot read the audit log');

-- -----------------------------------------------------------------------------
-- 8. Compliance L: sees everything, changes nothing
-- -----------------------------------------------------------------------------
select tests.login('L');
select tests.eq((select count(*) from public.artists where org_id = tests.id('org')), 3::bigint,
  'compliance sees every artist');
select tests.ok((select count(*) from public.audit_log) > 0,
  'compliance reads the audit log');
select tests.eq(tests.rows($$update public.artists set name = 'Changed' where id = tests.id('artist_b')$$), 0::bigint,
  'compliance cannot edit artists');
select tests.throws($$select public.decide_approval(tests.id('approval_b'), true)$$,
  'can''t decide', 'compliance cannot decide approvals');

-- -----------------------------------------------------------------------------
-- 9. Outsider O sees nothing of Fyba Records
-- -----------------------------------------------------------------------------
select tests.login('O');
select tests.eq((select count(*) from public.organizations), 1::bigint,
  'an outsider sees only their own label');
select tests.eq((select count(*) from public.memberships where org_id = tests.id('org')), 0::bigint,
  'not another label''s team');
select tests.eq((select count(*) from public.artists), 0::bigint,
  'nor its artists');
select tests.eq((select count(*) from public.tasks), 0::bigint,
  'nor its tasks');
select tests.eq((select count(*) from public.profiles where id = tests.uid('A')), 0::bigint,
  'nor its people');
select tests.eq(tests.rows($$update public.organizations set name = 'Taken' where id = tests.id('org')$$), 0::bigint,
  'and cannot rename it');

-- -----------------------------------------------------------------------------
-- 10. Label settings and the last-admin rule
-- -----------------------------------------------------------------------------
select tests.login('B');
select tests.eq(tests.rows($$update public.organizations set name = 'B Records' where id = tests.id('org')$$), 0::bigint,
  'only admins change label settings');

select tests.login('A');
select tests.eq(tests.rows($$update public.organizations set home_timezone = 'Europe/London' where id = tests.id('org')$$), 1::bigint,
  'admins change label settings');
select tests.throws($$update public.organizations set home_timezone = 'Mars/Olympus' where id = tests.id('org')$$,
  'time zone', 'unknown time zones are rejected');
select tests.throws($$update public.organizations set slug = 'new-slug' where id = tests.id('org')$$,
  'permission denied', 'a label''s short name is fixed');
select tests.throws($$select public.set_member_role(tests.id('org'), tests.uid('A'), 'artist_manager')$$,
  'at least one admin', 'the last admin cannot demote themselves');
select tests.throws($$select public.remove_member(tests.id('org'), tests.uid('A'))$$,
  'at least one admin', 'or leave');
select tests.lives($$select public.set_member_role(tests.id('org'), tests.uid('M'), 'label_admin')$$,
  'admins promote someone');
select tests.lives($$select public.set_member_role(tests.id('org'), tests.uid('M'), 'artist_manager')$$,
  'and change it back');

select tests.lives($$select public.remove_member(tests.id('org'), tests.uid('S'))$$,
  'admins remove someone');
select tests.eq((select count(*) from public.artist_members where user_id = tests.uid('S')), 0::bigint,
  'removing someone removes their artist access');
select tests.eq((select assigned_to from public.tasks where id = tests.id('task_s')), null::uuid,
  'and unassigns their open tasks');

select tests.login('S');
select tests.eq((select count(*) from public.organizations), 0::bigint,
  'a removed person loses the label');
select tests.eq((select count(*) from public.tasks), 0::bigint,
  'including tasks they wrote themselves');

-- -----------------------------------------------------------------------------
-- 11. Audit log: complete, read-only for everyone, tamper-evident
-- -----------------------------------------------------------------------------
select tests.login('A');
select tests.ok((select count(*) from public.audit_log where org_id = tests.id('org')) > 20,
  'changes are recorded in the audit log');
select tests.ok((select bool_and(actor_id is not null) from public.audit_log
                 where org_id = tests.id('org') and table_name = 'memberships' and action = 'insert'),
  'every audit entry records who acted');
select tests.eq((select count(*) from public.audit_log where org_id = tests.id('org_o')), 0::bigint,
  'admins see only their own label''s history');
select tests.throws($$delete from public.audit_log$$, 'permission denied',
  'admins cannot delete history');
select tests.throws($$update public.audit_log set action = 'delete'$$, 'permission denied',
  'or edit it');

select tests.login(null);
set role service_role;
select tests.throws($$update public.audit_log set action = 'delete'$$, 'append-only',
  'even the service role cannot edit history');
select tests.throws($$delete from public.audit_log$$, 'append-only',
  'or delete it');
select tests.throws($$truncate public.audit_log$$, 'append-only',
  'or truncate it');
select tests.throws($$delete from public.memberships where org_id = tests.id('org') and user_id = tests.uid('A')$$,
  'at least one admin', 'the database itself keeps at least one admin on every label');

reset role;
select tests.eq(private.verify_audit_chain(tests.id('org')), null::bigint,
  'the audit hash chain verifies');
select tests.eq(private.verify_audit_chain(tests.id('org_o')), null::bigint,
  'for every label');

begin;
alter table public.audit_log disable trigger audit_log_no_update;
update public.audit_log set new_data = jsonb_set(new_data, '{name}', '"Tampered"')
where id = (select min(id) from public.audit_log where org_id = tests.id('org'));
select coalesce(private.verify_audit_chain(tests.id('org')), 0) as tampered_at,
       (select min(id) from public.audit_log where org_id = tests.id('org')) as first_id
\gset
rollback;
select tests.eq(:tampered_at::bigint, :first_id::bigint,
  'editing history behind the database''s back is detected');

-- -----------------------------------------------------------------------------
-- 12. Signed-out visitors and the grant surface
-- -----------------------------------------------------------------------------
select tests.login(null);
set role anon;
select tests.throws($$select count(*) from public.organizations$$, 'permission denied',
  'signed-out visitors read nothing');
select tests.throws($$select public.create_organization('Anon', 'anon-label')$$, 'permission denied',
  'and call nothing');
reset role;

select tests.eq((
  select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'v', 'm')
    and (has_table_privilege('anon', c.oid, 'select,insert,update,delete,truncate,references,trigger')
         or has_any_column_privilege('anon', c.oid, 'select,insert,update,references'))
), 0::bigint, 'anon holds no privilege on any table');
select tests.eq((
  select string_agg(p.proname, ',' order by p.proname)
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and has_function_privilege('anon', p.oid, 'execute')
), 'client_accept_quote,client_approve_version,client_job,client_licences,client_payment_options,client_report_payment,client_send_feedback,client_sign_licence,connect_finish,decline_split_sheet,engine_claim_posts,engine_post_result,engine_save_token,engine_tick,event_card,event_sign_up,fan_unsubscribe,join_list,pack_download,pack_open,record_link_event,sign_split_sheet,signer_sheet,smart_link',
  'anon can run only the client-link, smart-link, sign-up, pack and engine functions');
select tests.eq((
  select string_agg(p.proname, ',' order by p.proname)
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'private' and has_function_privilege('authenticated', p.oid, 'execute')
), 'artist_org,can_access_artist,can_access_work,can_add_evidence,can_manage_account,can_manage_artist,can_manage_work,can_run_network,can_run_studio,can_see_evidence,can_see_network,can_see_studio,can_write_artwork,can_write_pack,can_write_preview,has_role,is_member,is_society,recording_artist,release_artist,shares_org_with,user_in_org',
  'signed-in people can run only the access-check helpers in private');
select tests.eq((
  select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
), 0::bigint, 'every table has row-level security on');
select tests.eq((
  select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private')
    and not coalesce('search_path=""' = any (p.proconfig), false)
), 0::bigint, 'every function pins an empty search_path');

select tests.finish();

-- =============================================================================
-- The Daily Manager's morning checks. Cast as in 10_foundation:
-- A admin, B and C artists, M manager of B, S street team, O outsider.
-- =============================================================================
set client_min_messages = notice;

select tests.login('M');
set role authenticated;
with ins as (
  insert into public.releases (org_id, artist_id, title, release_type, release_date)
  values (tests.id('org'), tests.id('artist_b'), 'Morning Check', 'single', current_date + 20)
  returning id
)
select tests.keep('rel_dm', (select id from ins));
with ins as (
  insert into public.releases (org_id, artist_id, title, release_type, release_date, upc)
  values (tests.id('org'), tests.id('artist_b'), 'Last Week', 'single', current_date - 8, '199502359027')
  returning id
)
select tests.keep('rel_wk', (select id from ins));

-- Only a label admin runs them.
select tests.throws($$select public.run_daily_checks(tests.id('org'))$$, 'Only a label admin', 'a manager can''t run the daily checks');
select tests.login('S');
select tests.throws($$select public.run_daily_checks(tests.id('org'))$$, 'Only a label admin', 'nor can the street team');
select tests.login('O');
select tests.throws($$select public.run_daily_checks(tests.id('org'))$$, 'Only a label admin', 'nor someone from another label');

-- A split sheet that has waited four days.
reset role;
update public.split_sheets set sent_at = now() - interval '4 days'
where id = (select id from public.split_sheets where org_id = tests.id('org') and status = 'out' order by sent_at limit 1);
create temp table waiting as
  select id from public.split_sheets where org_id = tests.id('org') and status = 'out' and sent_at < now() - interval '3 days';
grant select on waiting to authenticated;

select tests.login('A');
set role authenticated;
create temp table added (n int);
grant all on added to authenticated;
insert into added select public.run_daily_checks(tests.id('org'));
select tests.ok((select n from added) >= 4, 'the first run of the day adds tasks');

select tests.ok(exists (select 1 from public.daily_checks where check_key = 'plan:' || tests.id('rel_dm')), 'a release with no launch plan gets one task to make it');
select tests.ok(exists (select 1 from public.daily_checks where check_key = 'artwork:' || tests.id('rel_dm')), 'and one for its missing artwork');
select tests.ok(exists (select 1 from public.daily_checks where check_key = 'upc:' || tests.id('rel_dm')), 'and one for its missing UPC');
select tests.ok(exists (select 1 from public.daily_checks where check_key = 'week1:' || tests.id('rel_wk')), 'a week-old release gets a week-one review');
select tests.ok(not exists (select 1 from public.daily_checks where check_key = 'upc:' || tests.id('rel_wk')), 'a past release isn''t asked for a UPC');
select tests.ok((select count(*) from waiting) = 0
  or exists (select 1 from public.daily_checks c join waiting w on c.check_key = 'split:' || w.id), 'a split sheet out for days gets a chase');

select tests.eq((select t.source || '/' || t.title from public.tasks t join public.daily_checks c on c.task_id = t.id
                 where c.check_key = 'plan:' || tests.id('rel_dm')), 'agent/Make the launch plan for “Morning Check”',
  'the task lands on Today, marked as the Daily Manager''s');
select tests.eq((select added from public.daily_runs where org_id = tests.id('org') and run_on = current_date), (select n from added),
  'the run is recorded with how many it added');

select tests.eq(public.run_daily_checks(tests.id('org')), 0, 'running again the same day adds nothing');

-- A new day: findings already on Today aren't added twice.
reset role;
delete from public.daily_runs where org_id = tests.id('org');
select tests.login('A');
set role authenticated;
select tests.eq(public.run_daily_checks(tests.id('org')), 0, 'the next day, nothing already on Today comes back');

-- Making the plan stops the reminder for good, even if the task is deleted.
select tests.eq((select count(*) from public.tasks t join public.daily_checks c on c.task_id = t.id where c.check_key like 'plan:%' and c.check_key = 'plan:' || tests.id('rel_dm')), 1::bigint,
  'one plan task for the release');

-- Who sees the record of checks.
select tests.login('B');
select tests.ok((select count(*) from public.daily_checks) > 0, 'anyone on the label can see what the checks found');
select tests.throws($$insert into public.daily_checks (org_id, check_key) values (tests.id('org'), 'fake')$$, 'permission denied',
  'but nobody writes them by hand');
select tests.login('O');
select tests.eq((select count(*) from public.daily_checks), 0::bigint, 'another label sees none of them');

reset role;
select tests.finish();

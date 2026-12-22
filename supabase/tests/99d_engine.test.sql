-- =============================================================================
-- The engine: daily and weekly work on its own, and publishing approved posts.
-- Cast as in 10_foundation: A admin, B artist, M manager of B, O outsider.
-- =============================================================================
set client_min_messages = notice;

-- The tick runs signed out, and does nothing twice in a few minutes.
set role anon;
select tests.ok(public.engine_tick() ? 'daily', 'the worker''s schedule can run the tick signed out');
select tests.eq(public.engine_tick() ->> 'skipped', 'true', 'a second tick a moment later does nothing');
reset role;

-- A release with a date and no plan, for the daily work to find.
with ins as (
  insert into public.releases (org_id, artist_id, title, release_type, release_date)
  values (tests.id('org'), tests.id('artist_b'), 'Engine Room', 'single', current_date + 30)
  returning id
)
select tests.keep('rel_en', (select id from ins));

-- Numbers: one song growing, and catching on in Britain.
with imp as (
  insert into public.stat_imports (org_id, file_name, status) values (tests.id('org'), 'engine.csv', 'done') returning id
)
select tests.keep('imp_en', (select id from imp));
insert into public.track_stats (org_id, import_id, reporting_period, month, isrc, platform, country, delivery, units, revenue)
select tests.id('org'), tests.id('imp_en'), 'P', (date_trunc('month', current_date) - make_interval(months => n))::date,
       'JMENG2600001', 'Spotify', 'US', 'streaming', 100, 0.3
from generate_series(2, 4) n;
insert into public.track_stats (org_id, import_id, reporting_period, month, isrc, platform, country, delivery, units, revenue)
values (tests.id('org'), tests.id('imp_en'), 'P', (date_trunc('month', current_date) - interval '1 month')::date, 'JMENG2600001', 'Spotify', 'US', 'streaming', 250, 0.8),
       (tests.id('org'), tests.id('imp_en'), 'P', (date_trunc('month', current_date) - interval '1 month')::date, 'JMENG2600001', 'Spotify', 'GB', 'streaming', 150, 0.5);

create temp table daily as select private.engine_daily(tests.id('org'), current_date) as result;

select tests.ok((select (result ->> 'plans')::int from daily) >= 1, 'the daily work makes the launch plan for a release that has none');
select tests.ok(exists (select 1 from public.launch_steps where release_id = tests.id('rel_en')), 'the plan''s steps are on Today');
select tests.eq((select count(*) from public.posts where release_id = tests.id('rel_en') and status = 'draft'), 5::bigint,
  'and five draft posts wait for the release''s key days');
select tests.ok(not exists (select 1 from public.posts where release_id = tests.id('rel_en') and status <> 'draft'),
  'none of them is approved: drafts only');
select tests.ok(exists (select 1 from public.daily_checks where check_key like 'grow:JMENG2600001:%'), 'a growing song gets a push');
select tests.ok(exists (select 1 from public.daily_checks where check_key like 'country:JMENG2600001:GB:%'), 'and so does catching on in a new country');
select tests.ok(exists (select 1 from public.posts where caption like '%in GB playing%' and status = 'draft'), 'with a draft post for that crowd');
select tests.ok(exists (select 1 from public.engine_notes where org_id = tests.id('org') and kind = 'morning' and for_date = current_date
                        and jsonb_array_length(lines) >= 2), 'the morning note is written');

-- Running it again plans nothing new and drafts nothing twice.
select private.engine_daily(tests.id('org'), current_date);
select tests.eq((select count(*) from public.posts where release_id = tests.id('rel_en')), 5::bigint, 'nothing is drafted twice');
select tests.eq((select count(*) from public.daily_checks where check_key like 'grow:JMENG2600001:%'), 1::bigint, 'nor pushed twice');

-- The Monday report.
select tests.ok(private.engine_weekly(tests.id('org'), current_date) ? 'posted', 'the weekly report counts the week');
select tests.ok(exists (select 1 from public.engine_notes where org_id = tests.id('org') and kind = 'weekly'), 'and is kept for Home');

-- Who reads the notes, and the switch.
select tests.login('B');
set role authenticated;
select tests.ok((select count(*) from public.engine_notes) > 0, 'anyone on the label reads the notes');
select tests.throws($$select public.set_engine_on(tests.id('org'), false)$$, 'Only a label admin', 'only an admin turns the engine off');
select tests.login('O');
select tests.eq((select count(*) from public.engine_notes where org_id = tests.id('org')), 0::bigint, 'another label reads none of them');
select tests.ok(public.engine_status(tests.id('org')) is null, 'nor its status');
select tests.login('A');
select public.set_engine_on(tests.id('org'), false);
select tests.eq(public.engine_status(tests.id('org')) ->> 'on', 'false', 'an admin can turn it off');
select public.set_engine_on(tests.id('org'), true);
reset role;

-- Publishing. Posts other tests approved are set aside first.
update public.posts set status = 'cancelled' where status in ('approved', 'publishing');

-- A Facebook page connected, which registers the worker's key.
create temp table k as select repeat('k', 40) as good, repeat('z', 40) as bad;
grant select on k to anon, authenticated;
with a as (insert into public.social_accounts (org_id, artist_id, platform, handle)
           values (tests.id('org'), tests.id('artist_b'), 'facebook', 'B page') returning id)
select tests.keep('fb_b', (select id from a));
select tests.login('A');
set role authenticated;
create temp table st2 (state text);
grant all on st2 to authenticated, anon;
insert into st2 select public.connect_begin(tests.id('fb_b'));
set role anon;
select public.connect_finish((select state from st2), 'facebook', '1234', 'B page', 'enc:page', null, null, 'pages_manage_posts',
                             encode(sha256(convert_to((select good from k), 'UTF8')), 'hex'));
select tests.eq((select jsonb_array_length(public.engine_claim_posts((select good from k)))), 0, 'no posts are due yet');

-- An approved post due now.
select tests.login('A');
set role authenticated;
with p as (insert into public.posts (org_id, artist_id, caption, account_ids, scheduled_at)
           values (tests.id('org'), tests.id('artist_b'), 'Out now', array[tests.id('fb_b')], now()) returning id)
select tests.keep('post_en', (select id from p));
select public.approve_post(tests.id('post_en'));

set role anon;
select tests.eq(jsonb_array_length(public.engine_claim_posts((select bad from k))), 0, 'a wrong key claims nothing');
select tests.throws($$select public.engine_post_result((select bad from k), tests.id('post_en'), '{}', true, false)$$, 'isn''t being published',
  'nor reports anything');
create temp table claimed as select public.engine_claim_posts((select good from k)) as posts;
grant select on claimed to anon;
select tests.eq((select jsonb_array_length(posts) from claimed), 1, 'the worker''s key claims the due post');
select tests.eq((select posts -> 0 -> 'accounts' -> 0 ->> 'token_enc' from claimed), 'enc:page', 'with the encrypted access for its account');
select tests.eq(jsonb_array_length(public.engine_claim_posts((select good from k))), 0, 'a claimed post isn''t handed out twice');

-- A failure that can be retried goes again later; the third failure is final.
select tests.eq(public.engine_post_result((select good from k), tests.id('post_en'), jsonb_build_object(tests.id('fb_b')::text, '{"ok": false, "error": "busy"}'::jsonb), false, true),
  'approved', 'a failure goes back in line');
reset role;
select tests.ok((select next_try_at > now() from public.posts where id = tests.id('post_en')), 'to try again in a few minutes');
update public.posts set next_try_at = now() - interval '1 minute' where id = tests.id('post_en');
set role anon;
select tests.eq(jsonb_array_length(public.engine_claim_posts((select good from k))), 1, 'and is claimed again when it''s time');
select tests.eq(public.engine_post_result((select good from k), tests.id('post_en'), jsonb_build_object(tests.id('fb_b')::text, '{"ok": true, "id": "99"}'::jsonb), true, false),
  'posted', 'success marks it posted');
reset role;
select tests.eq((select status || '/' || (results -> tests.id('fb_b')::text ->> 'id') from public.posts where id = tests.id('post_en')), 'posted/99',
  'with what the platform answered');

-- The pause switch holds posts back.
select tests.login('A');
set role authenticated;
with p as (insert into public.posts (org_id, artist_id, caption, account_ids, scheduled_at)
           values (tests.id('org'), tests.id('artist_b'), 'Held', array[tests.id('fb_b')], now()) returning id)
select tests.keep('post_held', (select id from p));
select public.approve_post(tests.id('post_held'));
select public.set_posting_paused(tests.id('org'), true);
set role anon;
select tests.eq(jsonb_array_length(public.engine_claim_posts((select good from k))), 0, 'paused posting sends nothing');
select tests.login('A');
set role authenticated;
select public.set_posting_paused(tests.id('org'), false);

-- Three failures: failed, and a task to fix it.
set role anon;
select public.engine_claim_posts((select good from k));
select public.engine_post_result((select good from k), tests.id('post_held'), '{}', false, true);
reset role;
update public.posts set next_try_at = now() - interval '1 minute', attempts = 2 where id = tests.id('post_held');
set role anon;
select public.engine_claim_posts((select good from k));
select tests.eq(public.engine_post_result((select good from k), tests.id('post_held'), '{}', false, true), 'failed', 'after three tries it''s failed');
reset role;
select tests.ok(exists (select 1 from public.tasks where title like 'A post didn''t go out: “Held”%'), 'and a task says so');

-- Nobody else can claim or save access.
select tests.login('O');
select tests.throws($$select public.engine_save_token(repeat('z', 40), tests.id('fb_b'), 'enc', null, null)$$, 'isn''t connected',
  'a wrong key can''t replace access');
reset role;
select tests.finish();

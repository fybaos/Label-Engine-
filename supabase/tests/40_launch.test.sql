-- =============================================================================
-- Phase 3a launch kit tests. Runs after the earlier files and reuses their cast:
-- A admin, M manager of artist B, B artist B, C artist C, S street team,
-- L compliance, O another label's admin.
-- =============================================================================
set client_min_messages = notice;

-- -----------------------------------------------------------------------------
-- 1. M (B's manager) sets up a release for launch
-- -----------------------------------------------------------------------------
select tests.login('M');
set role authenticated;

with ins as (
  insert into public.releases (org_id, artist_id, title, release_type, release_date)
  values (tests.id('org'), tests.id('artist_b'), 'Gyal Dem Sugar', 'single', current_date + 35)
  returning id
)
select tests.keep('rel_l', (select id from ins));
with ins as (
  insert into public.recordings (org_id, artist_id, title) values (tests.id('org'), tests.id('artist_b'), 'Gyal Dem Sugar')
  returning id
)
select tests.keep('rec_l', (select id from ins));
insert into public.release_tracks (org_id, release_id, recording_id, track_number)
values (tests.id('org'), tests.id('rel_l'), tests.id('rec_l'), 1);

select tests.throws($$update public.releases set link_live = true where id = tests.id('rel_l')$$,
  'choose the link address', 'a smart link can''t go live without an address');
select tests.throws($$update public.releases set link_slug = 'Bad Slug!' where id = tests.id('rel_l')$$,
  'check constraint', 'link addresses are lower-case letters, numbers and dashes');
select tests.lives($$update public.releases set link_slug = 'gyal-dem-sugar', link_note = 'Out on every platform' where id = tests.id('rel_l')$$,
  'the manager picks the link address');
select tests.throws(format($$update public.releases set artwork_path = '%s/cover.jpg' where id = %L$$, gen_random_uuid(), tests.id('rel_l')),
  'different release', 'artwork must sit in the release''s own folder');
select tests.lives(format($$update public.releases set artwork_path = '%1$s/a.jpg', artwork_small_path = '%1$s/a-600.jpg' where id = %1$L$$, tests.id('rel_l')),
  'artwork in the release''s folder is accepted');

select tests.lives($$insert into public.release_links (org_id, release_id, platform, url, position)
  values (tests.id('org'), tests.id('rel_l'), 'spotify', 'https://open.spotify.com/track/abc', 1),
         (tests.id('org'), tests.id('rel_l'), 'apple_music', 'https://music.apple.com/jm/album/x/1', 2)$$,
  'the manager adds where to listen');
select tests.throws($$insert into public.release_links (org_id, release_id, platform, url)
  values (tests.id('org'), tests.id('rel_l'), 'spotify', 'https://open.spotify.com/track/other')$$,
  'duplicate key', 'one link per platform');
select tests.throws($$insert into public.release_links (org_id, release_id, platform, url)
  values (tests.id('org'), tests.id('rel_l'), 'deezer', 'http://deezer.com/x')$$,
  'check constraint', 'links must be https');

-- The launch plan
select tests.eq(public.plan_launch(tests.id('rel_l')), 11, 'planning the launch puts 11 steps on Today');
select tests.eq((select count(*) from public.tasks t join public.launch_steps s on s.task_id = t.id
                 where s.release_id = tests.id('rel_l') and t.source = 'rule' and t.artist_id = tests.id('artist_b')), 11::bigint,
  'each step is a task for the artist, marked as made by a rule');
select tests.eq((select t.title from public.tasks t join public.launch_steps s on s.task_id = t.id
                 where s.release_id = tests.id('rel_l') and s.step = 'pitch_deadline'), 'Last day to pitch “Gyal Dem Sugar” to Spotify',
  'tasks name the release');
select tests.eq((select (t.due_at at time zone o.home_timezone)::date - r.release_date
                 from public.tasks t join public.launch_steps s on s.task_id = t.id
                 join public.releases r on r.id = s.release_id join public.organizations o on o.id = r.org_id
                 where s.release_id = tests.id('rel_l') and s.step = 'deliver'), -28,
  'delivery is due four weeks before release');
select tests.eq(public.plan_launch(tests.id('rel_l')), 0, 'planning again changes nothing');

update public.tasks set status = 'done'
where id = (select task_id from public.launch_steps where release_id = tests.id('rel_l') and step = 'deliver');
update public.releases set release_date = current_date + 42 where id = tests.id('rel_l');
select tests.eq(public.plan_launch(tests.id('rel_l')), 10, 'after a date change, the 10 open steps move');
select tests.eq((select (t.due_at at time zone o.home_timezone)::date - r.release_date
                 from public.tasks t join public.launch_steps s on s.task_id = t.id
                 join public.releases r on r.id = s.release_id join public.organizations o on o.id = r.org_id
                 where s.release_id = tests.id('rel_l') and s.step = 'release_day'), 0,
  'and land on the new release day');
select tests.eq((select (t.due_at at time zone o.home_timezone)::date - r.release_date
                 from public.tasks t join public.launch_steps s on s.task_id = t.id
                 join public.releases r on r.id = s.release_id join public.organizations o on o.id = r.org_id
                 where s.release_id = tests.id('rel_l') and s.step = 'deliver'), -35,
  'finished steps keep their date');

-- The Spotify pitch
select tests.lives($$insert into public.pitches (org_id, release_id, recording_id, genres, moods, description)
  values (tests.id('org'), tests.id('rel_l'), tests.id('rec_l'), '{Dancehall}', '{Sexy,Energetic}', 'A summer dancehall single.')$$,
  'the manager drafts the pitch');
select tests.throws($$insert into public.pitches (org_id, release_id, platform) values (tests.id('org'), tests.id('rel_l'), 'spotify')$$,
  'duplicate key', 'one pitch per release');
select tests.throws($$update public.pitches set genres = '{a,b,c,d}' where release_id = tests.id('rel_l')$$,
  'check constraint', 'up to three genres');
select tests.throws($$update public.pitches set description = repeat('x', 501) where release_id = tests.id('rel_l')$$,
  'check constraint', 'the description fits Spotify''s 500 characters');
select tests.throws(format($$update public.pitches set recording_id = %L where release_id = %L$$, tests.id('rec_b'), tests.id('rel_l')),
  'on this release', 'the pitched song must be on the release');
select tests.throws($$update public.pitches set status = 'submitted', submitted_on = current_date + 40 where release_id = tests.id('rel_l')$$,
  'at least 7 days before release', 'a pitch dated inside the last week is refused');
select tests.lives($$update public.pitches set status = 'submitted' where release_id = tests.id('rel_l')$$,
  'a pitch marked submitted in time is accepted');
select tests.eq((select submitted_on from public.pitches where release_id = tests.id('rel_l')), current_date,
  'and dated today');

-- A riddim can't be pitched, and its plan leaves the pitch out.
with ins as (
  insert into public.releases (org_id, artist_id, title, release_type, release_date)
  values (tests.id('org'), tests.id('artist_b'), 'Sugar Cane Riddim', 'riddim', current_date + 30)
  returning id
)
select tests.keep('rel_riddim', (select id from ins));
select tests.eq(public.plan_launch(tests.id('rel_riddim')), 9, 'a riddim gets the plan without the Spotify pitch');
select tests.throws($$insert into public.pitches (org_id, release_id, status) values (tests.id('org'), tests.id('rel_riddim'), 'submitted')$$,
  'compilations', 'and can''t be marked as pitched');

with ins as (
  insert into public.releases (org_id, artist_id, title, release_type) values (tests.id('org'), tests.id('artist_b'), 'No Date Yet', 'single')
  returning id
)
select tests.keep('rel_nodate', (select id from ins));
select tests.throws($$select public.plan_launch(tests.id('rel_nodate'))$$, 'set the release date', 'a plan needs a release date');

-- -----------------------------------------------------------------------------
-- 2. Who else can do what
-- -----------------------------------------------------------------------------
select tests.login('B');
select tests.eq((select count(*) from public.release_links where release_id = tests.id('rel_l')), 2::bigint,
  'the artist sees their release''s links');
select tests.eq((select count(*) from public.launch_steps where release_id = tests.id('rel_l')), 11::bigint, 'and the launch plan');
select tests.eq(tests.rows($$update public.pitches set description = 'mine' where release_id = tests.id('rel_l')$$), 0::bigint,
  'but the label''s side of it stays with the label');
select tests.throws($$select public.plan_launch(tests.id('rel_l'))$$, 'only a label admin', 'artists can''t re-plan launches');

select tests.login('C');
select tests.eq((select count(*) from public.release_links) + (select count(*) from public.pitches)
                + (select count(*) from public.launch_steps where release_id = tests.id('rel_l')), 0::bigint,
  'another artist sees none of it');
select tests.login('S');
select tests.eq((select count(*) from public.pitches) + (select count(*) from public.link_events), 0::bigint,
  'nor does the street team');
select tests.login('O');
select tests.throws($$select public.plan_launch(tests.id('rel_l'))$$, 'only a label admin', 'nor another label');

-- -----------------------------------------------------------------------------
-- 3. The public smart link
-- -----------------------------------------------------------------------------
reset role;
select tests.login(null);
set role anon;

select tests.eq(public.smart_link('gyal-dem-sugar'), null::jsonb, 'a link that isn''t live shows nothing');
reset role;
select tests.login('M');
set role authenticated;
update public.releases set link_live = true where id = tests.id('rel_l');
reset role;
select tests.login(null);
set role anon;

select tests.eq(public.smart_link('Gyal-Dem-Sugar ') ->> 'title', 'Gyal Dem Sugar', 'a live link shows the release, ignoring case');
select tests.eq(public.smart_link('gyal-dem-sugar') ->> 'artist', 'Artist B', 'with the artist');
select tests.eq(jsonb_array_length(public.smart_link('gyal-dem-sugar') -> 'links'), 2, 'and where to listen');
select tests.eq(public.smart_link('gyal-dem-sugar') ->> 'released', 'false', 'and whether it''s out yet');
select tests.ok(position('Private' in public.smart_link('gyal-dem-sugar')::text) = 0
                and not (public.smart_link('gyal-dem-sugar') ? 'org_id')
                and not (public.smart_link('gyal-dem-sugar') ? 'id'),
  'without internal ids or notes');
select tests.throws($$select count(*) from public.release_links$$, 'permission denied', 'visitors can''t read tables directly');

select public.record_link_event('gyal-dem-sugar', 'view', null, 'jm', 'Kingston', 'instagram.com', 'visitor-1');
select public.record_link_event('gyal-dem-sugar', 'view', null, 'JM', 'Kingston', 'instagram.com', 'visitor-1');
select public.record_link_event('gyal-dem-sugar', 'click', 'spotify', 'JM', null, null, 'visitor-1');
select public.record_link_event('gyal-dem-sugar', 'click', 'apple_music', 'GB', null, null, 'visitor-2');
select public.record_link_event('gyal-dem-sugar', 'view', null, 'XX', null, null, 'visitor-3');
select public.record_link_event('gyal-dem-sugar', 'hack', null, null, null, null, null);
select public.record_link_event('no-such-link', 'view', null, null, null, null, null);
select tests.lives($$select public.join_list('gyal-dem-sugar', '  Fan@Example.COM ', 'Tash', 'jm', 'visitor-1')$$,
  'a fan joins the mailing list');
select tests.lives($$select public.join_list('gyal-dem-sugar', 'fan@example.com', null, null, 'visitor-1')$$,
  'joining twice is harmless');
select tests.throws($$select public.join_list('gyal-dem-sugar', 'not-an-email', null, null, null)$$,
  'doesn''t look right', 'a bad email is refused');
select tests.throws($$select public.join_list('no-such-link', 'a@b.co', null, null, null)$$,
  'isn''t live', 'a dead link takes no sign-ups');

reset role;
select tests.login('M');
set role authenticated;
select tests.eq((select count(*) from public.link_events where release_id = tests.id('rel_l') and kind = 'view'), 2::bigint,
  'repeat views from one visitor count once, unknown countries count without one');
select tests.eq((select count(*) from public.link_events where release_id = tests.id('rel_l') and kind = 'click'), 2::bigint,
  'clicks out are counted per platform');
select tests.eq((select string_agg(coalesce(country, '?'), ',' order by country nulls last)
                 from public.link_events where release_id = tests.id('rel_l') and kind = 'view'), 'JM,?',
  'countries are stored as two-letter codes');
select tests.eq((select count(*) from public.link_events where release_id = tests.id('rel_l') and kind = 'signup'), 1::bigint,
  'a sign-up is counted once');
select tests.eq((select email || '|' || name || '|' || country from public.fans where artist_id = tests.id('artist_b')),
  'fan@example.com|Tash|JM', 'the fan is saved cleaned up, under the artist');
select tests.ok((select consent_text like 'Email me about new music from Artist B.%' from public.fans where artist_id = tests.id('artist_b')),
  'with the words they agreed to');
select tests.lives($$update public.fans set unsubscribed_at = now() where artist_id = tests.id('artist_b')$$,
  'the manager can mark a fan unsubscribed');

select tests.login('B');
select tests.eq((select count(*) from public.fans), 0::bigint, 'artists don''t see fans'' emails');
select tests.eq((select count(*) from public.link_events where release_id = tests.id('rel_l')), 5::bigint,
  'but they do see their link''s numbers');
select tests.login('S');
select tests.eq((select count(*) from public.fans) + (select count(*) from public.link_events), 0::bigint,
  'the street team sees neither');

reset role;
select tests.login(null);
set role anon;
select tests.lives($$select public.join_list('gyal-dem-sugar', 'fan@example.com', null, null, 'visitor-9')$$,
  'an unsubscribed fan can join again');
reset role;
select tests.ok((select unsubscribed_at is null from public.fans where artist_id = tests.id('artist_b')),
  'which brings them back');

-- -----------------------------------------------------------------------------
-- 4. Artwork files
-- -----------------------------------------------------------------------------
select tests.eq((select public from storage.buckets where id = 'artwork'), true, 'the artwork bucket exists and shows by link');
select tests.login('M');
set role authenticated;
select tests.lives(format($$insert into storage.objects (bucket_id, name) values ('artwork', '%s/a.jpg')$$, tests.id('rel_l')),
  'the manager uploads artwork for the release');
select tests.throws(format($$insert into storage.objects (bucket_id, name) values ('artwork', '%s/a.jpg')$$, gen_random_uuid()),
  'row-level security', 'but not into a folder that isn''t a release');
select tests.login('B');
select tests.throws(format($$insert into storage.objects (bucket_id, name) values ('artwork', '%s/b.jpg')$$, tests.id('rel_l')),
  'row-level security', 'artists can''t replace the label''s artwork');
reset role;
select tests.login(null);
set role anon;
select tests.throws(format($$insert into storage.objects (bucket_id, name) values ('artwork', '%s/x.jpg')$$, tests.id('rel_l')),
  'row-level security', 'visitors can''t upload');

-- -----------------------------------------------------------------------------
-- 5. History
-- -----------------------------------------------------------------------------
reset role;
select tests.ok((select count(*) from public.audit_log where table_name in ('release_links', 'pitches', 'launch_steps')) >= 15,
  'links, pitches and plan steps are in the change history');
select tests.eq((select count(*) from public.audit_log where table_name in ('fans', 'link_events')), 0::bigint,
  'fans and link numbers are kept out of it');
select tests.eq(private.verify_audit_chain(tests.id('org')), null::bigint, 'the change history still verifies');

select tests.finish();

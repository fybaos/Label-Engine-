-- =============================================================================
-- Phase 3b numbers tests: loading Symphonic reports and who sees which numbers.
-- Cast as before: A admin, M manager of artist B, B artist B, C artist C,
-- S street team, L compliance, O another label.
-- =============================================================================
set client_min_messages = notice;

select tests.login('A');
set role authenticated;

with ins as (
  insert into public.recordings (org_id, artist_id, title, isrc)
  values (tests.id('org'), tests.id('artist_b'), 'Bad Fi Real', 'QZES71900001') returning id
)
select tests.keep('rec_s', (select id from ins));

-- -----------------------------------------------------------------------------
-- 1. Loading a report
-- -----------------------------------------------------------------------------
select tests.keep('imp1', public.start_stat_import(tests.id('org'), 'EarningsReport_JAN-19_FEB-19.csv', '{JAN-19,FEB-19}'));

select tests.lives($$insert into public.track_stats (org_id, import_id, reporting_period, month, isrc, platform, country, delivery, units, revenue)
  values (tests.id('org'), tests.id('imp1'), 'JAN-19', '2019-01-01', 'QZES71900001', 'Spotify', 'JM', 'streaming', 1000, 2.49),
         (tests.id('org'), tests.id('imp1'), 'JAN-19', '2019-01-01', 'QZES71900001', 'Apple Music', 'GB', 'streaming', 200, 1.02),
         (tests.id('org'), tests.id('imp1'), 'FEB-19', '2019-02-01', 'QZES71900001', 'Spotify', 'JM', 'streaming', 1500, 3.70),
         (tests.id('org'), tests.id('imp1'), 'FEB-19', '2019-02-01', 'QZES71900001', 'TikTok', 'ZA', 'ugc', 72000, 0.11),
         (tests.id('org'), tests.id('imp1'), 'FEB-19', '2019-02-01', 'GBXYZ1900009', 'Spotify', 'US', 'streaming', 300, 0.48),
         (tests.id('org'), tests.id('imp1'), 'FEB-19', '2019-02-01', null, 'YouTube Content ID', null, 'other', 50, 0.02)$$,
  'an admin loads the report''s rows');
select tests.throws($$insert into public.track_stats (org_id, import_id, reporting_period, month, isrc, platform, delivery, units, revenue)
  values (tests.id('org'), tests.id('imp1'), 'JAN-19', '2019-01-15', null, 'Spotify', 'streaming', 1, 0)$$,
  'check constraint', 'months are stored as the first of the month');
select tests.throws(format($$insert into public.track_stats (org_id, import_id, reporting_period, month, isrc, recording_id, platform, delivery, units, revenue)
  values (%L, %L, 'JAN-19', '2019-01-01', 'QZES71900001', %L, 'Spotify', 'streaming', 1, 0)$$, tests.id('org'), tests.id('imp1'), tests.id('rec_s')),
  'permission denied', 'songs are matched by the database, not by whoever uploads');

select tests.eq((public.finish_stat_import(tests.id('imp1')) ->> 'matched_rows')::int, 4, 'finishing matches rows to songs by ISRC');
select tests.eq((select row_count || '/' || units || '/' || to_char(first_month, 'YYYY-MM') || '/' || to_char(last_month, 'YYYY-MM')
                 from public.stat_imports where id = tests.id('imp1')), '6/75050/2019-01/2019-02', 'the import records its totals');
select tests.eq((select count(*) from public.track_stats where artist_id = tests.id('artist_b')), 4::bigint,
  'matched rows carry the song''s artist');
select tests.throws($$insert into public.track_stats (org_id, import_id, reporting_period, month, isrc, platform, delivery, units, revenue)
  values (tests.id('org'), tests.id('imp1'), 'FEB-19', '2019-02-01', null, 'Spotify', 'streaming', 1, 0)$$,
  'row-level security', 'a finished report takes no more rows');

-- Loading an overlapping report replaces those months instead of doubling them.
select tests.keep('imp2', public.start_stat_import(tests.id('org'), 'EarningsReport_FEB-19.csv', '{FEB-19}'));
insert into public.track_stats (org_id, import_id, reporting_period, month, isrc, platform, country, delivery, units, revenue)
values (tests.id('org'), tests.id('imp2'), 'FEB-19', '2019-02-01', 'QZES71900001', 'Spotify', 'JM', 'streaming', 1600, 3.95);
select public.finish_stat_import(tests.id('imp2'));
select tests.eq((select sum(units) from public.track_stats where org_id = tests.id('org')), 2800::numeric,
  'February was replaced, January kept');
select tests.eq((select count(*) from public.stat_imports where org_id = tests.id('org')), 2::bigint, 'both reports are listed');

-- Songs added later get matched on request.
select tests.keep('imp3', public.start_stat_import(tests.id('org'), 'EarningsReport_MAR-19.csv', '{MAR-19}'));
insert into public.track_stats (org_id, import_id, reporting_period, month, isrc, platform, country, delivery, units, revenue)
values (tests.id('org'), tests.id('imp3'), 'MAR-19', '2019-03-01', 'GBXYZ1900009', 'Spotify', 'US', 'streaming', 400, 0.64),
       (tests.id('org'), tests.id('imp3'), 'MAR-19', '2019-03-01', 'QZES71900001', 'Spotify', 'ZA', 'streaming', 900, 2.10),
       (tests.id('org'), tests.id('imp3'), 'MAR-19', '2019-03-01', 'QZES71900001', 'Spotify', 'JM', 'streaming', 800, 2.00),
       (tests.id('org'), tests.id('imp3'), 'MAR-19', '2019-03-01', null, 'YouTube Content ID', null, 'other', 50, 0.02);
select public.finish_stat_import(tests.id('imp3'));
insert into public.recordings (org_id, artist_id, title, isrc) values (tests.id('org'), tests.id('artist_c'), 'Late Add', 'GBXYZ1900009');
select tests.eq(public.match_stats(tests.id('org')), 1, 'songs added later are matched on request');

-- -----------------------------------------------------------------------------
-- 2. Reading numbers
-- -----------------------------------------------------------------------------
select tests.eq((public.stats_overview(tests.id('org')) -> 'songs' -> 0 ->> 'isrc'), 'QZES71900001', 'songs come back busiest first');
select tests.eq((public.stats_overview(tests.id('org')) -> 'songs' -> 0 -> 'series' ->> '2019-02'), '1600',
  'each song carries its plays per month');
select tests.eq(jsonb_array_length(public.stats_overview(tests.id('org'), '2019-03-01') -> 'months'), 1, 'a start month narrows the range');
select tests.eq(public.stats_overview(tests.id('org')) ->> 'latest_report', '2019-03', 'the newest report month comes back, to judge which months are complete');
select tests.eq((select x ->> 'country' from jsonb_array_elements(public.stats_song_countries(tests.id('org'), '2019-03-01')) x
                 where x ->> 'isrc' = 'QZES71900001' order by (x ->> 'last')::int desc limit 1), 'ZA',
  'per-country trends show where a song is moving');

select tests.login('B');
select tests.eq((select count(*) from public.track_stats), 5::bigint, 'an artist sees their own songs'' numbers');
select tests.eq((select sum((x ->> 'units')::bigint) from jsonb_array_elements(public.stats_overview(tests.id('org')) -> 'months') x),
  4500::numeric, 'and their totals only include their songs');
select tests.eq((select count(*) from public.stat_imports), 0::bigint, 'but not the report list');

select tests.login('C');
select tests.eq((select count(*) from public.track_stats), 1::bigint, 'another artist sees only theirs');
select tests.login('S');
select tests.eq((select count(*) from public.track_stats), 0::bigint, 'the street team sees no numbers');
select tests.login('M');
select tests.eq((select count(*) from public.track_stats), 5::bigint, 'the manager sees their artist''s numbers');
select tests.throws($$select public.start_stat_import(tests.id('org'), 'x.csv', '{APR-19}')$$, 'only a label admin', 'but can''t load reports');
select tests.login('L');
select tests.eq((select count(*) from public.track_stats where artist_id is null), 1::bigint,
  'compliance also sees rows that match no song');
select tests.login('O');
select tests.eq((select count(*) from public.track_stats) + (select count(*) from public.stat_imports), 0::bigint,
  'another label sees nothing');
select tests.throws($$select public.start_stat_import(tests.id('org'), 'x.csv', '{APR-19}')$$, 'only a label admin', 'or load reports here');

reset role;
select tests.login(null);
set role anon;
select tests.throws($$select public.stats_overview(tests.id('org'))$$, 'permission denied', 'signed-out visitors get nothing');

reset role;
select tests.finish();

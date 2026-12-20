-- =============================================================================
-- DEMO DATA ONLY: never run this against a real Supabase project.
-- scripts/make-demo-data.sh runs it on a throwaway Postgres after the
-- migrations, then saves every table and view as the app's demo data
-- (apps/web/src/demo/data.json), which the app shows at ?demo with nothing
-- saved anywhere. Every name here is made up.
-- =============================================================================
set client_min_messages = warning;

insert into auth.users (id, email, raw_user_meta_data) values
  ('d0000000-0000-4000-8000-000000000001', 'you@fyba.demo', '{"display_name": "Fyba"}'),
  ('d0000000-0000-4000-8000-000000000002', 'kemora@fyba.demo', '{"display_name": "Kemora"}'),
  ('d0000000-0000-4000-8000-000000000003', 'tavi@fyba.demo', '{"display_name": "Jah Tavi"}'),
  ('d0000000-0000-4000-8000-000000000004', 'shan@fyba.demo', '{"display_name": "Shanice Reid"}'),
  ('d0000000-0000-4000-8000-000000000005', 'dwayne@fyba.demo', '{"display_name": "Dwayne B"}');

select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}', false);

create temp table ids (name text primary key, id uuid);
insert into ids select 'org', public.create_organization('Fyba Music', 'fyba-music', 'usd', 'America/Jamaica');
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from ids where name = p $$;

select public.add_member(pg_temp.id('org'), 'kemora@fyba.demo', 'signed_artist');
select public.add_member(pg_temp.id('org'), 'tavi@fyba.demo', 'signed_artist');
select public.add_member(pg_temp.id('org'), 'shan@fyba.demo', 'artist_manager');
select public.add_member(pg_temp.id('org'), 'dwayne@fyba.demo', 'street_team');

insert into ids select 'fyba', public.create_artist(pg_temp.id('org'), 'Fyba', true, 'JM');
insert into ids select 'kemora', public.create_artist(pg_temp.id('org'), 'Kemora', false, 'JM');
insert into ids select 'tavi', public.create_artist(pg_temp.id('org'), 'Jah Tavi', false, 'GB');
select public.grant_artist_access(pg_temp.id('kemora'), 'd0000000-0000-4000-8000-000000000002', 'self');
select public.grant_artist_access(pg_temp.id('tavi'), 'd0000000-0000-4000-8000-000000000003', 'self');
select public.grant_artist_access(pg_temp.id('kemora'), 'd0000000-0000-4000-8000-000000000004', 'manager');

-- Today
insert into public.tasks (org_id, artist_id, title, priority, due_at, status) values
  (pg_temp.id('org'), pg_temp.id('kemora'), 'Send Island Fever stems to the mix engineer', 'high', now() - interval '1 day', 'open'),
  (pg_temp.id('org'), pg_temp.id('kemora'), 'Lock the Spotify pitch for Island Fever', 'urgent', now() + interval '3 hours', 'open'),
  (pg_temp.id('org'), pg_temp.id('tavi'), 'Book the video shoot location', 'normal', now() + interval '2 days', 'open'),
  (pg_temp.id('org'), pg_temp.id('fyba'), 'Approve the Night Shift Riddim artwork', 'normal', now() + interval '4 days', 'in_progress'),
  (pg_temp.id('org'), null, 'Renew the studio insurance', 'low', null, 'open'),
  (pg_temp.id('org'), pg_temp.id('tavi'), 'Upload London show posters', 'normal', now() - interval '3 days', 'done');
insert into public.approvals (org_id, artist_id, kind, summary, requested_by) values
  (pg_temp.id('org'), pg_temp.id('kemora'), 'feature_request', 'Kemora feature on a Toronto producer''s single: $1,200 flat', 'd0000000-0000-4000-8000-000000000004');

-- Catalog
insert into public.parties (org_id, name, kind, pro, ipi, publisher_name) values
  (pg_temp.id('org'), 'Fyba', 'person', 'BMI', '00712345678', 'Fyba Music Publishing'),
  (pg_temp.id('org'), 'Kemora Lewis', 'person', 'JACAP', '00798765432', null),
  (pg_temp.id('org'), 'Tavian Grant', 'person', 'PRS', null, null);
insert into ids select 'p_fyba', id from public.parties where name = 'Fyba';
insert into ids select 'p_kem', id from public.parties where name = 'Kemora Lewis';
insert into ids select 'p_tav', id from public.parties where name = 'Tavian Grant';

insert into public.releases (org_id, artist_id, title, release_type, status, release_date, upc, distributor, genre) values
  (pg_temp.id('org'), pg_temp.id('kemora'), 'Island Fever', 'single', 'submitted', current_date + 30, '196922481031', 'Symphonic', 'Dancehall'),
  (pg_temp.id('org'), pg_temp.id('fyba'), 'Night Shift Riddim', 'riddim', 'in_progress', current_date + 40, null, 'Symphonic', 'Dancehall'),
  (pg_temp.id('org'), pg_temp.id('tavi'), 'Roots & Culture', 'ep', 'live', current_date - 60, '196922480997', 'Symphonic', 'Reggae'),
  (pg_temp.id('org'), pg_temp.id('kemora'), 'Hawt Of It', 'single', 'live', current_date - 120, '196922480001', 'Symphonic', 'Dancehall');
insert into ids select 'r_island', id from public.releases where title = 'Island Fever';
insert into ids select 'r_night', id from public.releases where title = 'Night Shift Riddim';
insert into ids select 'r_roots', id from public.releases where title = 'Roots & Culture';
insert into ids select 'r_hawt', id from public.releases where title = 'Hawt Of It';

insert into public.works (org_id, artist_id, title, iswc) values
  (pg_temp.id('org'), pg_temp.id('kemora'), 'Island Fever', null),
  (pg_temp.id('org'), pg_temp.id('kemora'), 'Hawt Of It', 'T-345.246.800-1'),
  (pg_temp.id('org'), pg_temp.id('tavi'), 'Roots & Culture', 'T-345.246.801-2'),
  (pg_temp.id('org'), pg_temp.id('tavi'), 'Rise Up Jah Children', null);
insert into public.recordings (org_id, artist_id, work_id, title, isrc, duration_seconds, bpm, musical_key) values
  (pg_temp.id('org'), pg_temp.id('kemora'), (select id from public.works where title = 'Island Fever'), 'Island Fever', 'QZHN92600101', 187, 98, 'A minor'),
  (pg_temp.id('org'), pg_temp.id('kemora'), (select id from public.works where title = 'Hawt Of It'), 'Hawt Of It', 'QZHN92500044', 172, 102, 'F minor'),
  (pg_temp.id('org'), pg_temp.id('tavi'), (select id from public.works where title = 'Roots & Culture'), 'Roots & Culture', 'QZHN92500077', 241, 76, 'D major'),
  (pg_temp.id('org'), pg_temp.id('tavi'), (select id from public.works where title = 'Rise Up Jah Children'), 'Rise Up Jah Children', null, 228, 74, 'G major'),
  (pg_temp.id('org'), pg_temp.id('fyba'), null, 'Night Shift Riddim (Instrumental)', null, 195, 96, 'C minor');
insert into public.release_tracks (org_id, release_id, recording_id, track_number)
select pg_temp.id('org'), pg_temp.id(x.r), (select id from public.recordings where title = x.t), x.n
from (values ('r_island', 'Island Fever', 1), ('r_hawt', 'Hawt Of It', 1), ('r_roots', 'Roots & Culture', 1),
             ('r_roots', 'Rise Up Jah Children', 2), ('r_night', 'Night Shift Riddim (Instrumental)', 1)) x(r, t, n);
insert into public.work_writers (org_id, work_id, party_id, role, share)
select pg_temp.id('org'), w.id, pg_temp.id(x.p), 'composer_lyricist', x.s
from (values ('Island Fever', 'p_kem', 50), ('Island Fever', 'p_fyba', 50), ('Hawt Of It', 'p_kem', 60), ('Hawt Of It', 'p_fyba', 40),
             ('Roots & Culture', 'p_tav', 100)) x(t, p, s)
join public.works w on w.title = x.t;
insert into public.credits (org_id, recording_id, party_id, role)
select pg_temp.id('org'), r.id, pg_temp.id('p_fyba'), 'producer' from public.recordings r;
insert into public.registrations (org_id, work_id, society, status, reference)
select pg_temp.id('org'), w.id, x.s, x.st::public.registration_status, x.ref
from (values ('Hawt Of It', 'BMI', 'accepted', '58810234'), ('Hawt Of It', 'MLC', 'submitted', null), ('Roots & Culture', 'JACAP', 'prepared', null),
             ('Island Fever', 'BMI', 'not_started', null)) x(t, s, st, ref)
join public.works w on w.title = x.t;

-- Launch: smart link, fans, visits, pitch
update public.releases set link_slug = 'island-fever', link_live = true where id = pg_temp.id('r_island');
update public.releases set link_slug = 'hawt-of-it', link_live = true where id = pg_temp.id('r_hawt');
insert into public.release_links (org_id, release_id, platform, url, position) values
  (pg_temp.id('org'), pg_temp.id('r_island'), 'spotify', 'https://open.spotify.com/track/demo', 0),
  (pg_temp.id('org'), pg_temp.id('r_island'), 'apple_music', 'https://music.apple.com/demo', 1),
  (pg_temp.id('org'), pg_temp.id('r_island'), 'youtube', 'https://youtube.com/watch?v=demo', 2),
  (pg_temp.id('org'), pg_temp.id('r_island'), 'audiomack', 'https://audiomack.com/demo', 3),
  (pg_temp.id('org'), pg_temp.id('r_hawt'), 'spotify', 'https://open.spotify.com/track/demo2', 0);
insert into public.link_events (org_id, release_id, kind, platform, country, visitor, created_at)
select pg_temp.id('org'), pg_temp.id('r_island'),
       case when g % 9 = 0 then 'signup' when g % 3 = 0 then 'click' else 'view' end,
       case when g % 3 = 0 and g % 9 <> 0 then (array['spotify','apple_music','youtube','audiomack'])[1 + g % 4] end,
       (array['JM','JM','GB','US','JP','CA','NG','DE','JM','GB','US'])[1 + (g * 5) % 11],
       'v' || (g % 140), now() - (g * interval '37 minutes')
from generate_series(1, 420) g;
insert into public.fans (org_id, artist_id, email, name, country, source_release_id, consent_text, consented_at) values
  (pg_temp.id('org'), pg_temp.id('kemora'), 'keisha.b@mail.demo', 'Keisha Brown', 'JM', pg_temp.id('r_island'), 'Email me about new music from Kemora', now() - interval '2 days'),
  (pg_temp.id('org'), pg_temp.id('kemora'), 'marcus@mail.demo', 'Marcus', 'GB', pg_temp.id('r_island'), 'Email me about new music from Kemora', now() - interval '3 days'),
  (pg_temp.id('org'), pg_temp.id('kemora'), 'yuki.t@mail.demo', 'Yuki Tanaka', 'JP', pg_temp.id('r_island'), 'Email me about new music from Kemora', now() - interval '4 days'),
  (pg_temp.id('org'), pg_temp.id('kemora'), 'dre@mail.demo', 'Andre', 'US', pg_temp.id('r_island'), 'Email me about new music from Kemora', now() - interval '5 days'),
  (pg_temp.id('org'), pg_temp.id('kemora'), 'lena@mail.demo', null, 'DE', pg_temp.id('r_island'), 'Email me about new music from Kemora', now() - interval '6 days'),
  (pg_temp.id('org'), pg_temp.id('kemora'), 'tasha@mail.demo', 'Tasha', 'GB', pg_temp.id('r_island'), 'Email me about new music from Kemora', now() - interval '6 days');
insert into public.fan_blasts (org_id, artist_id, release_id, subject, body, status, sent_count, sent_at) values
  (pg_temp.id('org'), pg_temp.id('kemora'), pg_temp.id('r_hawt'), 'Hawt Of It is out', 'Hi {name}, Hawt Of It is out now.', 'sent', 212, now() - interval '118 days');
select public.plan_launch(pg_temp.id('r_island'));
insert into public.pitches (org_id, release_id, recording_id, status, genres, moods, styles, language, hometown, description)
select pg_temp.id('org'), pg_temp.id('r_island'), r.id, 'draft', '{Dancehall}', '{Party,Energetic}', '{Bashment}', 'English', 'Kingston, Jamaica',
  'A summer dancehall single built on a bright bashment groove, with Kemora''s melodic hook up front.'
from public.recordings r where r.title = 'Island Fever';

-- Studio
insert into public.studio_settings (org_id, business_name, default_currency, deposit_percent, revisions_included, payment_instructions)
values (pg_temp.id('org'), 'Fyba Studio', 'USD', 50, 2, 'PayPal or WiPay. Bank transfer on request.')
on conflict (org_id) do update set business_name = excluded.business_name;
insert into public.rates (org_id, service, name, unit, currency, price_cents, floor_cents, position) values
  (pg_temp.id('org'), 'production', 'Production', 'song', 'USD', 60000, 45000, 0),
  (pg_temp.id('org'), 'mixing', 'Mix', 'song', 'USD', 25000, 20000, 1),
  (pg_temp.id('org'), 'mastering', 'Master', 'song', 'USD', 7500, 6000, 2),
  (pg_temp.id('org'), 'recording', 'Studio time', 'hour', 'USD', 4000, 3500, 3),
  (pg_temp.id('org'), 'beat_lease', 'Beat lease', 'beat', 'USD', 5000, null, 4);
insert into public.clients (org_id, name, email, instagram, country) values
  (pg_temp.id('org'), 'Skylar J', 'skylar@mail.demo', 'skylarjmusic', 'US'),
  (pg_temp.id('org'), 'Ras Benji', 'benji@mail.demo', 'rasbenji', 'JM'),
  (pg_temp.id('org'), 'Nia Grace', 'nia@mail.demo', 'niagracevox', 'CA');
insert into public.jobs (org_id, client_id, title, stage, currency, deposit_percent, due_on, source)
select pg_temp.id('org'), c.id, x.t, x.s::public.job_stage, 'USD', 50, current_date + x.d, x.src
from (values ('Skylar J', 'Mix and master: Summer Ting', 'in_progress', 5, 'instagram'),
             ('Ras Benji', 'Production: Zion Gate', 'quoted', 14, 'whatsapp'),
             ('Nia Grace', 'Vocal session, 3 hours', 'booked', 2, 'email'),
             ('Skylar J', 'Master: Late Night', 'inquiry', 10, 'instagram')) x(cl, t, s, d, src)
join public.clients c on c.name = x.cl;
insert into public.job_lines (org_id, job_id, position, service, description, quantity, unit, unit_price_cents)
select pg_temp.id('org'), j.id, 0, x.sv::public.studio_service, x.descr, x.q, x.u, x.p
from (values ('Mix and master: Summer Ting', 'mixing', 'Mix', 1, 'song', 25000),
             ('Mix and master: Summer Ting', 'mastering', 'Master', 1, 'song', 7500),
             ('Production: Zion Gate', 'production', 'Production', 1, 'song', 60000),
             ('Vocal session, 3 hours', 'recording', 'Studio time', 3, 'hour', 4000)) x(t, sv, descr, q, u, p)
join public.jobs j on j.title = x.t;
insert into public.job_payments (org_id, job_id, kind, amount_cents, method, paid_on)
select pg_temp.id('org'), j.id, 'deposit', 16250, 'paypal', current_date - 6 from public.jobs j where j.title = 'Mix and master: Summer Ting';
insert into public.job_sessions (org_id, job_id, kind, starts_at, ends_at, place)
select pg_temp.id('org'), j.id, 'recording', date_trunc('day', now()) + interval '2 days 18 hours', date_trunc('day', now()) + interval '2 days 21 hours', 'Fyba Studio, Kingston'
from public.jobs j where j.title = 'Vocal session, 3 hours';
insert into public.beats (org_id, title, bpm, musical_key, genre, currency, lease_price_cents, exclusive_price_cents) values
  (pg_temp.id('org'), 'Gully Lights', 100, 'G minor', 'Dancehall', 'USD', 5000, 75000),
  (pg_temp.id('org'), 'Sunset Skank', 78, 'E major', 'Reggae', 'USD', 4000, 60000),
  (pg_temp.id('org'), 'Tokyo Dub', 140, 'A minor', 'Dub', 'USD', 4500, 65000);

-- Money
insert into public.artist_deals (org_id, artist_id, royalty_percent, frequency) values
  (pg_temp.id('org'), pg_temp.id('kemora'), 50, 'quarterly'),
  (pg_temp.id('org'), pg_temp.id('tavi'), 60, 'semiannual');
insert into public.ledger_entries (org_id, artist_id, kind, category, description, occurred_on, currency, amount_minor, recoupable) values
  (pg_temp.id('org'), pg_temp.id('kemora'), 'advance', 'advance', 'Signing advance', current_date - 150, 'USD', 150000, true),
  (pg_temp.id('org'), pg_temp.id('kemora'), 'expense', 'video', 'Hawt Of It video', current_date - 130, 'USD', 85000, true),
  (pg_temp.id('org'), pg_temp.id('kemora'), 'expense', 'ads', 'Instagram ads, Hawt Of It', current_date - 110, 'USD', 30000, true),
  (pg_temp.id('org'), pg_temp.id('tavi'), 'expense', 'mixing', 'Roots & Culture mixes', current_date - 80, 'USD', 60000, true),
  (pg_temp.id('org'), null, 'income', 'show', 'Studio rental, December', current_date - 10, 'USD', 42000, false);

-- Shows
insert into public.shows (org_id, artist_id, title, stage, promoter_name, venue, city, country, show_date, currency, fee_cents, deposit_percent, commission_percent, per_diem_cents, per_diem_days) values
  (pg_temp.id('org'), pg_temp.id('tavi'), 'Reggae Sundays', 'confirmed', 'Brixton Sound Ltd', 'Electric Brixton', 'London', 'GB', current_date + 21, 'GBP', 450000, 50, 15, 5000, 3),
  (pg_temp.id('org'), pg_temp.id('kemora'), 'Summer Splash', 'offered', 'Sumfest Promotions', 'Catherine Hall', 'Montego Bay', 'JM', current_date + 35, 'USD', 250000, 50, 15, 0, 0),
  (pg_temp.id('org'), pg_temp.id('tavi'), 'Shibuya Dub Night', 'inquiry', 'Dub Japan', 'Club Asia', 'Tokyo', 'JP', current_date + 70, 'USD', 600000, 50, 15, 6000, 4);
insert into public.show_payments (org_id, show_id, kind, amount_cents, method, paid_on)
select pg_temp.id('org'), s.id, 'deposit', 225000, 'bank_transfer', current_date - 4 from public.shows s where s.title = 'Reggae Sundays';
insert into public.show_travellers (org_id, show_id, name, role, passport_country, passport_expires_on, per_diem)
select pg_temp.id('org'), s.id, x.n, x.r, x.c, current_date + x.d, true
from public.shows s, (values ('Jah Tavi', 'artist', 'JM', 900), ('Selector K', 'dj', 'JM', 120)) x(n, r, c, d)
where s.title = 'Reggae Sundays';

-- Network
insert into public.contacts (org_id, name, kind, outlet, city, country, email, instagram) values
  (pg_temp.id('org'), 'DJ Smoothie', 'dj', 'Saturday Bashment', 'London', 'GB', 'smoothie@mail.demo', 'djsmoothie'),
  (pg_temp.id('org'), 'Natalie Fray', 'radio', 'Zip FM', 'Kingston', 'JM', 'nat@mail.demo', null),
  (pg_temp.id('org'), 'Koji Sato', 'dj', 'Mighty Crown Sound', 'Yokohama', 'JP', 'koji@mail.demo', null),
  (pg_temp.id('org'), 'Bree Okafor', 'press', 'Riddim Weekly', 'Lagos', 'NG', 'bree@mail.demo', 'riddimweekly');
insert into public.packs (org_id, release_id, title, kind, note) values
  (pg_temp.id('org'), pg_temp.id('r_island'), 'Island Fever DJ pack', 'dj_pack', 'Clean, dirty and instrumental.');
insert into public.pack_tracks (org_id, pack_id, title, position, duration_seconds)
select pg_temp.id('org'), p.id, x.t, x.n, 187 from public.packs p, (values ('Island Fever (Clean)', 1), ('Island Fever (Dirty)', 2), ('Island Fever (Instrumental)', 3)) x(t, n);
insert into public.pack_sends (org_id, pack_id, contact_id, mark_code, opens, downloads, sent_at)
select pg_temp.id('org'), p.id, c.id, x.m, x.o, x.d, now() - interval '2 days'
from public.packs p, public.contacts c join (values ('DJ Smoothie', 3, 2, 'KQ7RT2MZ'), ('Koji Sato', 1, 1, 'HW4PXB9C'), ('Natalie Fray', 0, 0, 'ZN8DGV3A')) x(n, o, d, m) on x.n = c.name;
insert into public.network_events (org_id, name, happens_on, place) values
  (pg_temp.id('org'), 'Kingston listening party', current_date + 9, 'Fyba Studio');

-- Protect
insert into public.takedown_cases (org_id, title, kind, platform, infringing_url, status, notes) values
  (pg_temp.id('org'), 'Island Fever leaked early', 'leak', 'youtube', 'https://www.youtube.com/watch?v=leakdemo', 'notice_sent', 'Uploaded by a fan page before release.');

-- Posts and missions
insert into public.social_accounts (org_id, artist_id, platform, handle, kind, connection, monetization, external_name, connected_at) values
  (pg_temp.id('org'), null, 'instagram', 'fybamusic', 'own', 'connected', 'on', 'fybamusic', now() - interval '20 days'),
  (pg_temp.id('org'), null, 'tiktok', 'fybamusic', 'own', 'not_connected', 'working_on_it', null, null),
  (pg_temp.id('org'), null, 'instagram', 'dancehallmemesja', 'meme', 'not_connected', 'not_eligible', null, null),
  (pg_temp.id('org'), pg_temp.id('kemora'), 'youtube', 'kemoraofficial', 'artist', 'connected', 'on', 'Kemora', now() - interval '8 days'),
  (pg_temp.id('org'), pg_temp.id('kemora'), 'x', 'kemoramusic', 'artist', 'not_connected', 'not_checked', null, null),
  (pg_temp.id('org'), null, 'discord', 'Fyba Street Team', 'own', 'not_connected', 'not_checked', null, null),
  (pg_temp.id('org'), null, 'whatsapp_channel', 'Fyba Music', 'own', 'not_connected', 'not_checked', null, null);
insert into public.posts (org_id, artist_id, release_id, caption, account_ids, scheduled_at, status, approved_at, approved_by)
select pg_temp.id('org'), pg_temp.id('kemora'), pg_temp.id('r_island'), x.c,
       array(select id from public.social_accounts where handle in ('fybamusic', 'kemoraofficial')),
       now() + x.at, x.s, case when x.s = 'approved' then now() end,
       case when x.s = 'approved' then 'd0000000-0000-4000-8000-000000000001'::uuid end
from (values ('Island Fever lands Friday. Pre-save at the link in bio', interval '1 day', 'approved'),
             ('Kemora in the studio, Island Fever behind the scenes', interval '2 days', 'draft'),
             ('POV: you just heard Island Fever for the first time', interval '3 days', 'draft')) x(c, at, s);
insert into public.missions (org_id, artist_id, release_id, title, details, points, due_at) values
  (pg_temp.id('org'), pg_temp.id('kemora'), pg_temp.id('r_island'), 'Request Island Fever on Zip FM', 'Call or text the request line during the drive-time show.', 20, now() + interval '5 days'),
  (pg_temp.id('org'), pg_temp.id('kemora'), pg_temp.id('r_island'), 'Make a TikTok with the hook', 'Use the official sound. Post the link as proof.', 30, now() + interval '7 days'),
  (pg_temp.id('org'), null, null, 'Put up posters in Half Way Tree', null, 15, now() + interval '3 days');
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000005","role":"authenticated"}', false);
insert into public.mission_entries (org_id, mission_id, user_id, proof_url)
select pg_temp.id('org'), m.id, 'd0000000-0000-4000-8000-000000000005', 'https://www.tiktok.com/@dwayneb/video/demo'
from public.missions m where m.title = 'Make a TikTok with the hook';
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}', false);

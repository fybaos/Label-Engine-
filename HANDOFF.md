# Fyba OS: handoff notes

Phase 0 of the build plan ("Fyba OS Build Plan" doc): the foundation everything else sits on.

## What's built and proven

**Database** (`supabase/migrations/20261202000001_foundation.sql`)

- Labels, team roles, artists and who works on them, tasks, approvals.
- Six roles: label admin, artist manager, artist, collaborator, street team, compliance and legal.
- Row-level security on every table. Signed-out visitors get nothing, with two exceptions: since Phase 2, a client can open their own job through its link; since Phase 3, fans can open a live smart link and sign up.
- Roles change only through admin functions. Nobody can promote themselves.
- A label always keeps at least one admin, even if someone deletes accounts directly.
- Approvals can only be decided by an admin or the artist's own manager, once.
- An append-only change history, hash-chained so tampering shows. Not even the service key can edit or delete it.

**Proof:** `scripts/test-db.sh` builds a throwaway Postgres, applies the migration and runs 118 checks as each role. They all pass. Deliberately breaking a rule makes them fail; that's been checked too.

**App** (`apps/web`, an installable web app for phone and desktop)

- Sign in with an emailed code. There are no passwords.
- First run asks you to set up your label.
- **Today:** overdue, today, coming up and undated tasks. Quick add, tick to finish, edit, and approve or decline requests.
- **Artists:** add artists, set where they're based, and give teammates access as the artist, a manager or team.
- **Team:** add people by email, change roles, remove people.
- **Settings:** your profile, plus label name, currency and home time zone for admins.
- Clean and modern design, with light and dark themes that follow your device. Artists show as colour monograms. Red, amber and green only ever mean overdue, today and done.
- No sample or fake data anywhere. Every screen shows what's in the database.
- Checks: TypeScript, 30 unit tests and a production build all pass.

## Live setup (done on 3 Dec 2026)

- **Live app:** https://fyba-os.fybafgm.workers.dev (Cloudflare account Fybafgm, Worker `fyba-os`, deploys on every push to `main`)
- **Database:** Supabase org "Fyba OS", project "Fyba OS Project" (`eohcpmkfxekicefmhuqm`). The migration has run, and signed-out requests are refused on the live project.
- **Auth URLs:** Site URL is the live app. Redirect URLs are the live app and `http://localhost:5173`.

To sign in, use the email of the Fyba OS Supabase account (see below for why). Fyba OS emails a sign-in link. Open it on the same device.

### Next: an email sender (needed before your team signs in)

On Supabase's built-in sender, sign-in emails only go to people on the Supabase account's own team, about two an hour. The email templates also can't be edited, so the email has a link but no code. To fix both:

1. Create a free account with an email sender such as Resend or Brevo, and verify a sending domain.
2. In Supabase, go to **Authentication → Emails → SMTP Settings** and enter its SMTP details. Type the password there yourself; never paste it in chat.
3. Then in **Authentication → Emails → Templates**, add this line to both **Magic link or OTP** and **Confirm sign up**:
   `<p>Your Fyba OS code: <strong>{{ .Token }}</strong></p>`

The code is what makes the installed iPhone app work. A tapped link opens Safari, not the home-screen app, but a code can be typed into the app. The email-blast module will need the same sender later anyway.

### Running it on your own computer

You need Node 22 or newer:
```
cd apps/web
npm install
npm run dev
```
Open http://localhost:5173. It uses the same live database.

### Putting it online: Cloudflare Workers

The app is hosted as a Cloudflare Worker that serves static files. The settings are already in `apps/web/wrangler.jsonc`, and the public Supabase values are in `apps/web/.env.production`. Use a Cloudflare account that's separate from Simply Shipped's.

1. In Cloudflare, go to **Workers & Pages → Create → Import a repository**. Connect the **fybaos** GitHub account and pick **Label-Engine-**.
2. Use these settings:
   - Project name: `fyba-os`. It must match the `name` in `wrangler.jsonc`, or the build fails.
   - Root directory: `apps/web`
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy` (the default)
3. Click **Deploy**. Each push to `main` deploys again automatically. Other branches get preview versions.
4. Copy the live address (`https://fyba-os.<your-subdomain>.workers.dev`). In Supabase, go to **Authentication → URL Configuration**, set it as the Site URL and add it under Redirect URLs.
5. To install it on a phone, open the address. On iPhone, use Share → Add to Home Screen. On Android or desktop Chrome, use Install app.

A custom domain can come later from the Worker's **Settings → Domains & Routes**, once the domain is on the same Cloudflare account.

To deploy by hand from a computer instead: `cd apps/web && npx wrangler login && npm run deploy`.

## Keys: what's safe where

| Value | Safe to share? | Where it goes |
|---|---|---|
| Project URL | Yes | `apps/web/.env.production` (committed), `.env.local` |
| Publishable key (`sb_publishable_…`) | Yes, it's public by design | same |
| Secret / service-role key | **Never** | Nowhere in this app. Only future server jobs |
| Database password | **Never** | Only GitHub secrets, for the deploy workflow |

`apps/web/.env.production` holds only the two public values, so the Cloudflare build needs no extra settings. `apps/web/.env.local` (your machine) is git-ignored.

## Repo layout

```
supabase/migrations/   database changes, applied in order
supabase/tests/        local Supabase stand-in + 351 access checks (foundation, catalog, studio, launch, numbers)
scripts/test-db.sh     runs the checks on a throwaway Postgres 16+
apps/web/              the app (React, TypeScript, Vite, Tailwind, installable PWA)
.github/workflows/     CI on every push; manual database deploy
```

## Everyday commands

```
scripts/test-db.sh                 # database checks (needs Postgres 16+ installed)
cd apps/web && npm test            # unit tests
cd apps/web && npm run typecheck   # types
cd apps/web && npm run build       # production build in apps/web/dist
```

## Deploying later database changes

From now on, database changes ship from GitHub, not the SQL Editor.

**One-time setup:** create a token in Supabase under **Account → Access Tokens** (name it "GitHub deploys"). Then in GitHub, go to **Label-Engine- → Settings → Secrets and variables → Actions → New repository secret** and add it as `SUPABASE_ACCESS_TOKEN`. Type it into GitHub only, never into chat.

**Each time:** go to **Actions → Deploy database → Run workflow**, or ask Claude to start it. It:

1. reruns all the access checks and stops if any fail
2. shows which migrations the live project already has
3. applies only the new ones

The first time, put `20261202000001` in "already applied", because that one was run by hand in the SQL Editor. Tick "Only show what would run" for a dry run.

## Rules for every future migration

- Enable row-level security on every new table and revoke everything from `anon`.
- Grant `authenticated` only the columns people may write. Status, approval, authorship and money fields go through functions.
- Security-definer functions use `set search_path = ''` and live in `private` unless the app calls them.
- Add checks to `supabase/tests/` for each new rule. The grant-surface checks at the end of the test file already fail if anything leaks to `anon`.
- Nothing that sends, posts, pays, signs or publishes runs without a decided approval.

## Phase 1: catalog, credits and registrations (built 3 Dec 2026)

**Database** (`supabase/migrations/20261203000001_catalog.sql`)

- Releases (single, EP, album, riddim, compilation) with UPC, catalog number, distributor and status.
- Recordings with ISRC, length, explicit flag and version (Clean, Instrumental, Radio Edit). Tracks link recordings to releases, so one master can sit on a riddim and its own single.
- Songs (compositions) with ISWC. Songwriters and splits are saved all at once through `save_work_writers()` and can never total more than 100%.
- People and companies (writers, producers, publishers) with PRO and IPI. Credits link them to recordings.
- Registrations for BMI, ASCAP, SESAC, Songtrust, The MLC, SoundExchange, JACAP, JAMMS, PPL, PRS and SOCAN, each with a status, reference number, filing date, and a letter-of-direction flag for SoundExchange.
- Codes are cleaned on the way in (`us-abc-26-00001` becomes `USABC2600001`) and checked against their real formats.
- Access follows the artist. Whoever can see an artist sees its catalog. Admins and that artist's manager edit it. Compliance reads everything, and street team sees none of it.
- **51 more checks** in `supabase/tests/20_catalog.test.sql` (169 in total).

**App:** a new **Catalog** tab.

- **Release list:** status, UPC, and a count of what's left to fix.
- **Release page:** a "What's missing" list, release details and tracks.
- **Track panel:** recording, song and splits, credits, and registrations.
- **What's missing** covers the ISRC, UPC, release date, split totals, writers without a PRO or IPI, registrations with a PRO or Songtrust, The MLC and SoundExchange, the producer's letter of direction, and a clean version. These rules are in `apps/web/src/lib/catalog.ts` and unit-tested.
- **Import from Symphonic** (admins) reads Symphonic's earnings report CSV and adds every release, track, UPC, ISRC, catalog number and artist it hasn't seen. Running it again only adds what's new.

**Live since 3 Dec 2026.** The Deploy database workflow ran all the checks and applied the catalog migration, then the pull request was merged and Cloudflare published it.

## Phase 2: the studio desk (built 4 Dec 2026)

**Database** (`supabase/migrations/20261203000002_studio.sql`)

- **Rate card:** a price and a floor (the least you'll take) per service: production, beat lease, exclusive beat, songwriting, recording by the hour, mixing, mastering, feature. Any currency, so JMD and USD prices sit side by side.
- **Clients and jobs.** A job moves from inquiry to quote sent, booked, in progress, delivered and done, or didn't go ahead. Booking a session or delivering a version moves it along, and every stage change stamps its own date.
- **Quotes:** lines copy their floor from the rate card. `send_quote()` refuses a quote under your floor unless you confirm it. Totals come from one view, `job_money`, so the app, Today and the client link always agree.
- **Sessions, versions, payments, invoices:** delivered versions are numbered and carry revision notes and sign-off. Payments can be deposits, payments or refunds. `issue_invoice()` numbers invoices in order from the starting number you choose.
- **The client link:** every job has an unguessable link. A signed-out visitor can run only four functions: read their own job, accept the quote, ask for changes on the newest version, and sign off. They never see floor prices, private notes, contact details or other jobs. Links to the full-quality files stay hidden until the balance is paid, unless you release them early. `reset_client_link()` cuts off an old link.
- **Previews bucket** in Supabase Storage holds watermarked MP3s at unguessable paths, up to 25 MB each. Only label admins can write to it, and nobody can list it.
- **Access:** only label admins run the desk. Compliance can read it. Managers, artists and street team see none of it.
- **91 more checks** in `supabase/tests/30_studio.test.sql` (260 in total).

**App**

- **Studio tab** (admins and compliance): jobs grouped by stage, each with the one thing it needs next, plus what's still to collect.
- **Log an inquiry:** the client, what they want, where it came from, their message and the deadline. One tap prices it from your rate card.
- **Job page:**
  - **Quote:** lines with a warning when you're under your floor, plus discount, deposit and terms. A ready-made quote message goes out by WhatsApp, DM or email.
  - **Work:** sessions, and deliveries with preview players and revision rounds.
  - **Money:** payments, balance, invoice, and releasing files early.
  - **Admin:** the client link, details and private notes.
- **Watermarked previews:** pick the mix (WAV, MP3, FLAC or M4A). The browser lays a soft two-note bell over it every 25 seconds, dips the music under it, and encodes a 128 kbps MP3. Only the preview is uploaded. The full-quality file stays on your computer and goes out as a Drive, Dropbox or WeTransfer link.
- **Client link page:** the client accepts the quote, sees sessions in their own time zone, plays previews, asks for changes and signs off. It also shows the invoice with how to pay, prints or saves as a PDF, and unlocks the full-quality files once paid.
- **Today** shows studio sessions for today and tomorrow, and the jobs waiting on you.
- **Rate card and terms:** prices and floors, your usual currency, deposit, revision rounds, how long quotes stay valid, how to pay you, your terms, and the invoice prefix and first number.

MP3 encoding uses LAME through `@breezystack/lamejs` (LGPL-3.0). It loads only inside the preview worker, as its own file.

**Live since 4 Dec 2026.** The Deploy database workflow applied the studio migration after all its checks passed, then the pull request was merged.

## Phase 3a: the launch kit (built 4 Dec 2026)

**Database** (`supabase/migrations/20261204000001_launch.sql`)

- **Launch plan:** `plan_launch()` puts 11 steps on Today, each timed from the release date, from delivering to Symphonic 4 weeks out through the week-one review. Riddims and compilations get 9, because Spotify won't take editorial pitches for them. Run it again after moving the date: open steps move, finished ones stay put.
- **Spotify pitch:** one song from the release, up to three genres, styles and moods, and a description of up to 500 characters. It can't be marked as pitched inside the last 7 days.
- **Smart links:** each release gets an address, a note, artwork, and links per platform. Views, clicks out and sign-ups are counted with the visitor's country. A visitor who repeats the same action within 30 minutes counts once.
- **Fans:** people who signed up for an artist's email, with the exact words they agreed to. Fans are kept out of the change history so someone can be deleted completely. Only admins and the artist's manager see their emails.
- **Artwork bucket:** public by path. Only whoever manages the release can write to it.
- **Signed-out visitors** can now run three more functions: `smart_link()`, `record_link_event()` and `join_list()`.
- **65 more checks** in `supabase/tests/40_launch.test.sql` (325 in total).

**Worker** (`apps/web/worker/index.ts`): the app's Cloudflare worker now handles `/l/...`. Everything else is still the static app.
- `/l/<slug>` is a plain HTML page, about 14 KB, so it opens fast on any phone. Before release it shows the artwork, the date and an email sign-up. After release it lists every platform.
- WhatsApp, Instagram and X read the title, date and 600 px artwork for link previews. Link-preview bots aren't counted as visits.
- `/l/<slug>/go/<platform>` counts the click with the visitor's country and city, then sends them on.
- `/l/<slug>/join` adds a fan. It works without JavaScript.
- It reads data with the public key only. The settings are in `apps/web/wrangler.jsonc`.

**App**
- **Release page:** artwork, plus a **Launch** box with the date and the smart link's status.
- **Launch page:**
  - **Plan:** the dates, with progress taken from Today.
  - **Spotify pitch:** the 7-day countdown, genre and mood pickers, a first draft built from your notes, and **Copy for Spotify for Artists**.
  - **Smart link:** the address, artwork upload (resized in the browser to 1200 and 600 px), platform links, and a live switch.
  - **Find the other platforms:** once a song is out, Odesli (song.link) finds its other links.
  - **Numbers:** views, people, clicks out, sign-ups, platforms and countries, plus the fans list as a CSV.

**Live since 4 Dec 2026.** The database deploy ran first, then the merge; Cloudflare deployed the worker with the app.

## Phase 3b: numbers from your Symphonic reports (built 4 Dec 2026)

**Database** (`supabase/migrations/20261204000002_stats.sql`)
- **Loading reports:** `start_stat_import()` clears the reporting periods a report covers. The rows go in, then `finish_stat_import()` matches them to songs by ISRC. Loading an overlapping report replaces those months, so nothing is counted twice. Voided lines count against plays.
- **Who sees numbers:** they follow the artist. Artists and their managers see their own songs. Admins and compliance also see rows that match no song. Only admins load reports, and the database (not the uploader) links rows to songs.
- **Reading numbers:** `stats_overview()` and `stats_song_countries()` run with the caller's rights, so every total includes only what that person may see. `match_stats()` links songs added to the catalog after their report was loaded.
- **26 more checks** in `supabase/tests/50_stats.test.sql` (351 in total).

**App:** a **Numbers** page, linked from Catalog.
- **Loading:** an admin loads a Symphonic Earnings Report CSV. It's read in the browser and loaded in batches of 1,000 rows. Your full January 2019 to September 2026 report is 14,477 rows: 846,820 plays and $1,326.60.
- **Totals:** plays, earnings and per-1,000 rate, for the last 12 months or all time.
- **Songs:** each with whether it's up or down lately.
- **Platforms:** grouped into the names people know, each with what it pays per 1,000 plays.
- **Countries,** and the list of reports loaded.
- **Which month counts:** each Symphonic report mostly covers the month before it, so trends are judged on the month before the newest report.
- **What's moving:** these findings follow the plan's rescue playbooks. Each comes with three fixes, and **Add these to Today** spreads them over the next week.
  - A song growing (at least 1.5 times its usual month).
  - A song heating up in a country (at least double there).
  - A song that has slowed (half or less).
  - A new release that didn't land (under a quarter of your usual first month).

## Next

- **Studio extras:** beat leases and exclusives with licence PDFs (a beat sold exclusively can't be leased again), plus a custom producer tag for previews.
- **Phase 3, last part:** the clip maker (vertical clips from a song's hook, with artwork and lyrics).
- **Later phases:** split sheets for e-signature (Phase 5) and online payments (Phase 6).

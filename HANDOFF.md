# Fyba OS: handoff notes

Phase 0 of the build plan ("Fyba OS Build Plan" doc): the foundation everything else sits on.

## What's built and proven

**Database** (`supabase/migrations/20261202000001_foundation.sql`)

- Labels, team roles, artists and who works on them, tasks, approvals.
- Six roles: label admin, artist manager, artist, collaborator, street team, compliance and legal.
- Row-level security on every table. Signed-out visitors get nothing.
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
supabase/tests/        local Supabase stand-in + the 118 access checks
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

**To switch it on in the live app:** in Supabase **SQL Editor**, run `supabase/migrations/20261203000001_catalog.sql` once, then merge the pull request. If the migration hasn't run, the Catalog tab shows an error.

## Next: Phase 2, the studio desk

Inquiry, quote (with your floor price), booked session, delivered mixes and stems, paid invoice. After that come release dates and artwork in the catalog, and stream and earnings history from the same Symphonic report.

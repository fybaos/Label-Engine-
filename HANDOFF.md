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

After this first one, database changes ship from GitHub, not the SQL editor:

1. Repo **Settings → Secrets and variables → Actions**. Add the secrets `SUPABASE_ACCESS_TOKEN` (a Supabase personal access token) and `SUPABASE_DB_PASSWORD`, and the variable `SUPABASE_PROJECT_REF` (`eohcpmkfxekicefmhuqm`).
2. Because the first migration went in by hand, tell the CLI once. From a computer with the Supabase CLI, run: `supabase link --project-ref eohcpmkfxekicefmhuqm` then `supabase migration repair 20261202000001 --status applied`.
3. From then on: **Actions → Deploy database → Run workflow**. It reruns all the access checks first and stops if any fail.

## Rules for every future migration

- Enable row-level security on every new table and revoke everything from `anon`.
- Grant `authenticated` only the columns people may write. Status, approval, authorship and money fields go through functions.
- Security-definer functions use `set search_path = ''` and live in `private` unless the app calls them.
- Add checks to `supabase/tests/` for each new rule. The grant-surface checks at the end of the test file already fail if anything leaks to `anon`.
- Nothing that sends, posts, pays, signs or publishes runs without a decided approval.

## Next: Phase 1, Catalog, credits and registrations

Songs and recordings with ISRC/ISWC, writers and splits with IPI numbers, credits (producer, engineer, mixer), and a registration tracker for BMI, Songtrust, The MLC, SoundExchange, JACAP, JAMMS and PPL: what's filed, reference numbers and letters of direction. Details are in the build plan doc.

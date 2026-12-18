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

### Phase 4: studio extras (built 17 Dec 2026)

**Database** (`supabase/migrations/20261217000001_beats.sql`)
- **Beats:** title, BPM, key, genre, lease and exclusive prices, and a tagged preview.
- **Licences** (lease or exclusive) belong to a studio job, so the money runs through the quote, invoice and payments you already have. A licence starts as a draft. `issue_licence()` numbers it (L-0001 …) and locks its terms. To fix a mistake, void it with `void_licence()` and issue a new one.
- **Exclusives:** a beat sold exclusively can't be licensed again, and the database never holds two live exclusives on one beat. Leases issued before the exclusive stay valid, and the licence says so. Voiding the exclusive puts the beat back on sale.
- **The client link** gets two more functions, `client_licences()` and `client_sign_licence()`. The buyer reads the licence, ticks to agree, types their name to sign, and prints or saves it as a PDF.
- **Producer tag:** upload your voice tag once. Previews of beats and deliveries carry it in place of the bell.
- **45 more checks** in `supabase/tests/60_beats.test.sql`.

**App**
- **Studio → Beats:** your beats for sale, with previews. **Sell a licence** opens the job, puts the price on the quote, and drafts the licence.
- **Job page → Beat licences:** change the terms (streams, sales, videos, radio, live shows, years, your publishing and master shares, credit line, governing law), then issue, void or print.
- **Rate card page → Your producer tag.**

## Phase 3, last part: the clip maker (built 17 Dec 2026)

- From a release's launch page, **Make a clip.** Pick the song file. The clip starts at the loudest stretch, or click anywhere on the waveform.
- Choose a length (15 to 60 seconds) and a shape: 9:16, 4:5 or 1:1.
- It uses the release artwork, the title, the artist and a bottom line like "Out Friday · link in bio".
- Lyrics are spread evenly, or timed by tapping along.
- The browser records an MP4 (WebM in Firefox) to download or share. Nothing is uploaded or posted. Recording runs in real time, so a 30-second clip takes 30 seconds.

## Phase 5, first part: split sheets for e-signature (built 17 Dec 2026)

**Database** (`supabase/migrations/20261217000002_split_sheets.sql`)
- `send_split_sheet()` freezes a song's writers and shares, which must total exactly 100%. The frozen copy gets a SHA-256 fingerprint, and each writer gets their own signing link.
- Editing the splits later never changes a sheet that went out. Sending a new sheet voids the open one.
- Signing records the typed name and time, plus the device's address and browser. A writer can also say what's wrong instead of signing.
- Only whoever manages the song can read the signing links, through `split_sheet_links()`. Artists see who has signed, not the links.
- **42 more checks** in `supabase/tests/70_split_sheets.test.sql` (438 database checks in total).

**App**
- **Song and songwriters → Split sheet:** send it for signatures and share each writer's link by WhatsApp, email or copy. Then see who has opened it, signed it, or flagged a problem.
- You get a warning when the splits have changed since the sheet went out.
- **Signing page** at `#/s/<token>`: no sign-in. It shows the sheet and the signatures, with print or save as PDF.

## Next

These are from the build plan, in its order.
- **Phase 4, auto-posting and messaging:** needs your accounts first. That means a Meta developer app with Professional Instagram accounts, a Google Cloud project with the YouTube APIs, X API access, and a TikTok-approved scheduler.
- **Phase 5, the rest:** the contract X-ray (an AI review of incoming contracts, which needs an AI API key and the attorney's clause review) and society export files (BMI, The MLC, SoundExchange).
- **Phase 6, money:** import a distributor statement, match it by ISRC, recoup expenses, and produce a draft royalty statement you approve.
- **Phase 7:** bookings and touring.
- **Phase 8:** industry network and radio.
- **Not in the plan, but asked about:** card payments on the client link. This needs a provider that pays out to you; Stripe doesn't take Jamaican businesses, so PayPal or WiPay.

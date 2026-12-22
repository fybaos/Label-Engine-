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

## Phase 6: money (built 19 Dec 2026, draft PR, not live yet)

**Database** (`supabase/migrations/20261218000001_money.sql`, written on 18 Dec, recovered and finished on 19 Dec)
- **Deals:** each artist's royalty share and how often they get a statement.
- **Ledger:** every amount in or out (expenses, advances, income, payouts), in any currency, with the exchange rate, its date and its source locked on the entry. Nobody edits or deletes an entry, not even an admin; a mistake is reversed, and both rows stay.
- **Royalty statements** are worked out by the database from the Symphonic earnings on the Numbers page: earnings at the rate you give, the artist's share, then recoupment of what they owe back. A statement is a draft until an admin approves it, and approving refuses if any figure changed since the draft. Artists see only their own approved statements.
- **Payouts** are recorded against an approved statement and can't go over what's owed. Fyba OS records money you sent; it never sends it.
- **Payments from the client link:** the studio sets a PayPal.me name and/or any https pay link (WiPay, a bank page). The client sees what's due now (deposit first, then the balance) and can say "I've paid". That waits on the job until an admin confirms it arrived, and only then counts as a payment.
- **68 more checks** in `supabase/tests/80_money.test.sql` (506 database checks in total).

**App**
- **Money** (sidebar, and a button on Catalog for phones): who's owed what, statements, the ledger and deals. A statement page has refresh, approve, delete draft, record a payout, void with a reason, a note, and print or save as PDF.
- **Studio → Rate card and terms → Paying from the client link:** the PayPal.me name and pay link.
- **Job page → Money:** client-reported payments to confirm or turn down. The studio board counts them.
- **Client link:** a Pay card with the amount due, Pay with PayPal, your pay link, and "I've paid".
- Checks: TypeScript, 144 unit tests and a production build pass.

**To put it live** (waits on your yes): merge the PR, then run Actions → Deploy database. The migration only adds tables and columns; it changes nothing that's there.

## Phase 7: bookings and touring (built 19 Dec 2026, draft PR, not live yet)

**Database** (`supabase/migrations/20261219000001_bookings.sql`)
- **Shows** for one artist on one date, with promoter, venue, fee, bonus, deposit %, commission %, per diems and an advancing sheet (contact on the day, set time, load-in, soundcheck, hotel, ground, hospitality, tech).
- **Stages** move only through `move_show()`: inquiry, offer out, confirmed, advanced, played, settled, or cancelled with a reason. Confirming needs a fee. Advancing needs the deposit in, a contact on the day, and nobody whose passport runs out before the show. Playing waits for the date. Settling needs every cent in, and then the money is frozen.
- **Touring party:** name, role, per diem or not, and only the passport's country and expiry date. Passport numbers are never stored.
- **Costs** with who pays them. Promoter-paid costs are kept but don't come off the net. `show_money` works out deposit, received, balance, commission, costs, per diems and net.
- Admins and the artist's manager run shows; the artist and compliance read them; street team and collaborators see none.
- **38 more checks** in `supabase/tests/90_bookings.test.sql` (544 database checks in total).

**App**
- **Shows:** coming up and past, each with its stage and the most urgent warning. A show page has the stage bar with the next step, money and payments, the touring party with passport warnings (expired, or under six months left abroad), per diems, the advancing sheet (printable), costs and details.
- **Phone:** the tab bar keeps four tabs and a **More** tab for everything else.

## Phase 5, the rest: society files and the contract check (built 19 Dec 2026, draft PR)

No database change; both run in the browser from data you already have.
- **Catalog → Society files:** CSVs for **The MLC** (one row per writer), **BMI, JACAP and other PROs** (one row per writer) and **SoundExchange** (one row per recording). Each file is checked first: shares must total 100%, PRO writers need an IPI, the MLC needs an ISRC, SoundExchange skips recordings with no ISRC. Download stays off until every "fix" item is done. Check the column order against each society's current template before uploading.
- **Catalog → Contract check:** paste a contract and get the key terms (term, percentages, law, amounts), the clauses that most often hurt artists (forever, 360, cross-collateralised, ownership transferred, options, name and likeness …) each with a plain meaning and the sentence it came from, and what the contract doesn't mention (accounting, audit, termination, law). Nothing is saved or sent. The AI review and the attorney's clause library slot in behind the same report once there's an AI key and the attorney has reviewed the clauses.

## Phase 8: industry network and radio (built 19 Dec 2026, draft PR)

**Database** (`supabase/migrations/20261219000002_network.sql`)
- **Contacts:** DJs, radio, press, promoters, curators, labels, with outlet, city, email, WhatsApp and Instagram. One per email.
- **QR sign-up:** an event gets a QR code. Scanning opens a short form (`#/e/<token>`); it needs the person's consent, and the words they agreed to are kept. Closing the event turns the QR off.
- **DJ packs:** a pack has tracks; each recipient gets their own copy and their own link (`#/p/<token>`). Opens and every download are counted; a link can be turned off.
- Label admins and artist managers run it; compliance reads it; artists and street team don't see it.
- **29 more checks** in `supabase/tests/95_network.test.sql` (573 database checks in total).

**Per-recipient watermark** (`apps/web/src/lib/tracemark.ts`)
- Each copy carries a quiet noise pattern from that recipient's code, shaped to sit about 34 dB under the music. Copies are made in the browser and uploaded as 320 kbps MP3s; the full-quality original never leaves your computer.
- **Network → DJ packs → Trace a leaked copy:** give it your original and the leaked file; it lines them up, takes the original away and finds whose pattern is left. Tested on shifted, quieter, noisy copies. Real-world robustness to heavy re-encoding (low-bitrate rips, TikTok audio) still needs testing with real files.

**App:** Network (Contacts, QR sign-up with a printable QR, DJ packs with copy, WhatsApp and email buttons per recipient). Nothing is sent for you; the buttons open your own WhatsApp or mail with the link filled in.

## Phase 10: protection and crisis (built 19 Dec 2026, draft PR)

**Database** (`supabase/migrations/20261219000003_protect.sql`)
- **Takedown cases:** what, where (YouTube, Instagram, TikTok …), the address, and a status from open to notice sent, removed, refused or closed (dated automatically).
- **Evidence log:** notes, links and files (screenshots, downloads) in a private `evidence` bucket. Every item is timed by the database and sealed with a hash of the one before. Nobody can edit or remove an item, not even the database owner without switching the lock off, and `verify_case_evidence()` shows where a forced change broke the chain.
- **Crisis switch** (`set_crisis`, label admins only, needs a reason): while it's on, DJ pack links and downloads stop. Phase 4's posting queue checks it too. Everyone on the label sees a red strip across the app.
- **25 more checks** in `supabase/tests/97_protect.test.sql` (598 database checks in total).

**App:** Protect (the switch, takedown cases, a case page with the sealed log, "Check the log", and a ready-to-paste notice for the platform's copyright form). Trace a leaked copy is linked from here and from DJ packs.

## Phase 4 and Phase 9: the posting queue and street-team missions (built 19 Dec 2026, draft PR)

**Database** (`supabase/migrations/20261219000004_posting_missions.sql`)
- **Accounts** to post to (Instagram, Facebook, YouTube, X, TikTok, WhatsApp Channel), per artist or for the label. No tokens are stored in these tables; an account is marked connected only by the official sign-in, which isn't built yet.
- **Posts:** written as drafts, approved by an admin or the artist's manager (`approve_post`), scheduled, then frozen. `posts_due` is what a publisher may send now; it's empty while posting is paused (`set_posting_paused`) or crisis mode is on, and nothing new can be approved during a crisis.
- **Missions** for the street team, with proof (a link or a note), points checked by someone else, and a leaderboard. They run in the app now; Discord can mirror them later.
- **25 more checks** in `supabase/tests/99_posting_missions.test.sql` (623 database checks in total).

**App:** Posts (pause switch, composer with per-platform caption limits, drafts, scheduled, done, accounts) and Missions (post, "I did it", check entries, leaderboard).

**Still needs your accounts before posts actually go out:** a Meta developer app with Professional Instagram accounts (Instagram, Facebook, comment-to-DM), a Google Cloud project with the YouTube APIs, X API access, and a TikTok-approved scheduler. Then the publishing worker (a Cloudflare cron that reads `posts_due`) and the sign-in flows get built.

## Live on 19 Dec 2026

PRs 8 to 13 were merged into main in order, and Actions → Deploy database ran once and succeeded, so every table above is on the live project.

## Connecting accounts, email to fans, memes and the demo (built 20 Dec 2026, draft PR)

**Database** (`supabase/migrations/20261219000005_connect_blasts.sql`)
- **Accounts** gain Discord, a kind (yours, artist, brand, meme page, fan page, one you look after) and where monetization stands.
- **Connecting** goes through each platform's own sign-in. `connect_begin()` gives a one-time state (15 minutes); the worker finishes with `connect_finish()`, which works once. Access arrives encrypted by the worker (AES-GCM with `TOKEN_KEY`, which the database never sees) and sits in `private.account_tokens`, which no app user can read. `disconnect_account()` throws it away. WhatsApp Channels stay one-tap.
- **Email to fans:** `fan_blasts`, written in the app and sent once. `blast_claim()` hands the worker the list (fans who agreed and haven't left, optionally by country) and marks it as going out; the crisis switch stops it. Every fan has their own unsubscribe link (`fan_unsubscribe()`, no sign-in).
- **33 more checks** in `supabase/tests/99b_connect_blasts.test.sql` (656 database checks in total).

**Worker** (`apps/web/worker/connect.ts`)
- `/api/connect/start` and `/connect/callback/<platform>` for Meta (Instagram and Facebook), Google (YouTube), X (with PKCE), TikTok and Discord (which creates a channel webhook for missions).
- `/api/blast/send` sends through Resend, 100 at a time, with one-click unsubscribe headers. `/u/<token>` asks before it unsubscribes, so mail scanners can't.
- **To switch on**, in Cloudflare → Workers → fyba-os → Settings → Variables, add as secrets: `TOKEN_KEY` (any long random text, once), then per platform `META_APP_ID`/`META_APP_SECRET`, `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`, `X_CLIENT_ID`/`X_CLIENT_SECRET`, `TIKTOK_CLIENT_KEY`/`TIKTOK_CLIENT_SECRET`, `DISCORD_CLIENT_ID`/`DISCORD_CLIENT_SECRET`, and for email `RESEND_API_KEY` and `BLAST_FROM`. Each platform's app needs the return address `https://<your domain>/connect/callback/<platform>`. The app shows these steps when Connect is pressed before setup. Check scopes and endpoints against each platform's current docs when you make the apps.

**App**
- **Posts → Accounts:** Connect, Reconnect and Disconnect per account, the kind of page, and monetization.
- **Memes** (sidebar, and from a release's launch page): top-and-bottom, caption, them-vs-me and big-words memes in 9:16, 4:5 or 1:1, from a photo, a video or the release artwork, with starter lines. Add the song and it saves as a video with the loudest part. Nothing is posted for you.
- **Launch page → Email fans:** a release-day email drafted for you, by country if you like, saved and sent once.
- **Demo:** `/?demo` (also linked from the sign-in page) runs the whole app on made-up sample data in the browser. Nothing is sent or saved. `scripts/make-demo-data.sh` rebuilds `apps/web/src/demo/data.json` from `supabase/demo/seed.sql` and the real migrations; dates move with today.

## Ask Fyba, the agents, the Daily Manager and the new look (built 21 Dec 2026)

**Look:** two dark themes, picked in Settings → Look. Studio Night (near-black and warm amber, Space Grotesk) is the default; Yard Glass (deep green glass and lime, Plus Jakarta Sans) is the other. Tokens live in `apps/web/src/index.css`; `lib/theme.ts` keeps the choice on the device. Printing still uses white paper.

**Home** (`screens/Home.tsx`) replaces the task list as the first screen: the next release (countdown, launch steps, sign-ups, the Spotify pitch window), today's posts, songs that need a push (from the Numbers findings), Ask Fyba and this month's numbers. Tasks moved to the sidebar's Work group. Navigation: Home, Songs, Content, Memes, Ask, Money, then Work.

**Ask Fyba** (`screens/Ask.tsx`, `lib/guides.ts`, `lib/agents.ts`):
- 8 guides (releasing, royalties, registration, copyright and riddims, deals, pitching, content, the team) and 6 playbooks covering the subjects of the build plan's books (Passman 11th, Allen 6th, Harrison 9th, Kohn 5th, Brabec 8th, Reynolds 3rd), all in our own words. Registration draws on Royalti.io's Apache-2.0 notes on CWR.
- 11 helpers: Ask Fyba (expert), Growth Analyst, Content, Pitch & Press, Contract X-Ray, Deal Desk, Inbox Triage, Manager, Booking, Video, Design. Each is Claude with a job description, grounded in the guides and the label's own details (next releases; numbers for Growth; the rate card for Deal Desk).
- Without a key, questions are answered from the guides. With the worker secret `ANTHROPIC_API_KEY` (the label's own key, billed per use), `worker/agent.ts` streams answers from `claude-opus-5-5` with server-side fallbacks. Only signed-in members of a label can ask. Nothing a helper writes is sent anywhere.

**Daily Manager** (`supabase/migrations/20261221000001_daily_manager.sql`): `run_daily_checks(org)` runs once a day per label when a label admin opens Home. It adds one task (source `agent`) per finding, never twice: a release in the next 8 weeks with no launch plan, missing artwork or UPC, a split sheet unsigned after 3 days, a quote unanswered after 3 days, and a week-one review. 18 more checks in `supabase/tests/99c_daily_manager.test.sql`.

## Next

- **Make the platform apps** (see above), then build the publishing worker that reads `posts_due`, and Instagram comment-to-DM.
- **Discord** for missions, and **stream recordings into clips** (Phase 9). The clip maker already makes clips from songs.
- **Contract check, AI version:** needs an AI API key and the attorney's clause-library review.
- **Card payments that confirm themselves:** needs a PayPal or WiPay business account and its API keys.
- **Put the 20 Dec work live:** merge its PR, then run Actions → Deploy database once.

### AI video with Higgsfield (21 Dec 2026)
- Memes → **AI video** (`#/memes/ai`): describe a scene, or start from release artwork; pick 5, 10 or 15 seconds and Tall, Square or Wide. Higgsfield's Wan 3.0 (text-to-video or image-to-video, 720p, sound off because the song goes on in the meme maker) makes the clip.
- Finished clips come back through the worker (`/api/video/:id/file`) so the meme maker can draw words on them; **Make a meme** hands the clip straight in. Higgsfield keeps files 7 days; the list of recent videos is kept on the device.
- Worker: `worker/video.ts`, rules in `src/lib/video.ts` (tests in `video.test.ts`). A start picture may only be a public file in the label's own Supabase storage.
- To turn on: create an API key at console.higgsfield.ai, then add Cloudflare secrets `HIGGSFIELD_API_KEY_ID` and `HIGGSFIELD_API_KEY_SECRET`. Each video uses the label's Higgsfield credits.

### Tools that work with no keys (21 Dec 2026)
- **Tools** (`#/tools`, in the main nav): content planner (`lib/contentPlan.ts`, saves draft posts at 7 PM local, nothing approved or posted), 8 fill-in documents (`lib/templates.ts`: producer, feature, booking, clearance letter, press release, pitch email, one-sheet, invoice; copy, download or print), 4 calculators (`lib/calculators.ts`: streaming earnings with editable rates, split, advance payback, show budget). Tests in `lib/tools.test.ts`.
- Home shows **Get set up** (6 steps) for a new label until done or hidden.
- Empty Tasks offers the label setup list (9 tasks); empty Missions offers 4 street-team missions (`lib/starters.ts`). Songs lets a new label add its artist in place.
- Shortcut chips to the matching tools on Money, Content, Studio, Shows and Network (`components/QuickLinks.tsx`).
- `?demo=new` shows the app as a brand-new label sees it.

### Look (22 Dec 2026)
- Four looks in Settings → Look. **Island Light** (mint white and green) is the default; Studio Night, Yard Glass and Daylight are the others. The saved choice uses the key `fyba-os.look`.

### The engine (22 Dec 2026)
- `worker/engine.ts` runs every 10 minutes (`triggers.crons` in `wrangler.jsonc`). Database side: `supabase/migrations/20261222000001_engine.sql`, tests in `supabase/tests/99d_engine.test.sql` and `src/lib/engine.test.ts`.
- **engine_tick()** (signed out, does each label's work at most once a day, at most one tick every 4 minutes): from 6 AM label time the Daily Manager checks, songs that need a push from the loaded numbers (growing, slowing, catching on in a new country; up to 3 a day, each once, with a draft post for good news), a launch plan plus 5 draft posts for any release dated in the next 4 months with no plan, and the morning note. Mondays from 7 AM: the weekly report. Notes live in `engine_notes` and show at the top of Home.
- **Publishing:** posts a person approved go out at their time to Facebook Pages, Instagram (pictures and Reels), X, Discord, YouTube (videos up to 200 MB) and TikTok (pull from URL). Failed tries go again after 10 and 20 minutes; the third failure marks the post failed and adds a task. Expired access is renewed for YouTube, X and TikTok. The worker proves itself with a key made from `TOKEN_KEY`; the database keeps its hash, registered when an account is connected. The pause and crisis switches stop it.
- Settings → **Engine** shows what runs, the last runs, and a switch to turn it off.
- It never posts anything a person didn't approve, and never sends email or spends.

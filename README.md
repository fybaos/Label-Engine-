# Fyba OS

One place to run an independent music business: your own releases, the artists you produce, mix or manage, your team, and the business around the music. It's built for reggae and dancehall but works in any market, on phone and desktop.

Phases 0 to 10 of the "Fyba OS Build Plan" are built: catalog and rights, the studio desk, the launch kit and numbers, money and royalties, shows, the industry network, posting, missions and protection. Access rules are enforced by the database itself. What still needs outside accounts is listed at the end of HANDOFF.md.

- **Start here:** [HANDOFF.md](HANDOFF.md) covers the 10-minute setup, what's proven and what's next.
- **App:** `apps/web` (React, TypeScript, Vite, Tailwind). It's an installable web app, light and dark.
- **Database:** `supabase/migrations`, with checks in `supabase/tests`.

```
scripts/test-db.sh                      # 674 database access checks on a throwaway Postgres
cd apps/web && npm install && npm run dev
```

## Principles

- No bots, fake streams, fake accounts or detection tricks. Growth comes from real fans and official channels only.
- Nothing is sent, posted, paid, signed or published without a person approving it.
- Social accounts connect through official sign-in only. Passwords are never stored.
- Secrets never live in the app or in chat.

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowRight, Check, MessageCircle, Sparkles, X } from 'lucide-react'
import { Loading } from '../components/ui'
import { artworkPublicUrl } from '../lib/artwork'
import type { Release } from '../lib/catalog'
import { useLoad, useNow } from '../lib/hooks'
import { insights, judgeMonth, monthLabel, type Insight, type Overview, type SongCountry } from '../lib/insights'
import { canPitch, pitchWindow, stepsFor } from '../lib/launch'
import { PLATFORM_NAMES, POST_COLUMNS, type Post, type SocialAccount, type SocialPlatform } from '../lib/posting'
import { canSeeMoney } from '../lib/roles'
import { db, rows } from '../lib/supabase'
import { addDays, dayKey, daysBetween, deviceTimeZone, formatClock, startOfDayISO } from '../lib/time'
import { formatMoney } from '../lib/money'
import { useWorkspace } from '../workspace'
import { sendToAsk } from './Ask'
import { useAgentSetup } from '../lib/agentClient'

type NextRelease = Pick<Release, 'id' | 'title' | 'artist_id' | 'release_type' | 'release_date' | 'artwork_small_path' | 'link_slug' | 'link_live'>

interface HomeData {
  next: NextRelease | null
  stepsDone: number
  stepsTotal: number
  signups: number
  posts: Post[]
  accounts: Pick<SocialAccount, 'id' | 'platform'>[]
  overview: Overview | null
  countries: SongCountry[]
  titles: Map<string, string>
  fans: number
  decisions: number
  overdue: number
  releases: number
  allPosts: number
  notes: EngineNote[]
}

interface EngineNote {
  kind: 'morning' | 'weekly'
  for_date: string
  title: string
  lines: { text: string; href?: string }[]
}

const RELEASE_TYPES: Record<string, string> = { single: 'Single', ep: 'EP', album: 'Album', riddim: 'Riddim', compilation: 'Compilation' }
const ARTS = ['art-b', 'art-c', 'art-d'] as const

function count(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
  if (n >= 10_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`
  return new Intl.NumberFormat('en-US').format(Math.round(n))
}

export function HomeScreen() {
  const { org, me, artists, artistById } = useWorkspace()
  const timeZone = useMemo(deviceTimeZone, [])
  const now = useNow()
  const today = dayKey(now, timeZone)
  const seesBooks = canSeeMoney(me.role)

  const home = useLoad<HomeData>(async () => {
    const client = db()
    const start = startOfDayISO(new Date(), timeZone)
    const end = startOfDayISO(new Date(Date.now() + 86_400_000), timeZone)
    const [upcoming, posts, accounts, fans, approvals, overdue, recordings, releaseCount, postCount, notes] = await Promise.all([
      client
        .from('releases')
        .select('id, title, artist_id, release_type, release_date, artwork_small_path, link_slug, link_live')
        .eq('org_id', org.id)
        .gte('release_date', today)
        .order('release_date')
        .limit(1),
      client.from('posts').select(POST_COLUMNS).eq('org_id', org.id).gte('scheduled_at', start).lt('scheduled_at', end).neq('status', 'cancelled').order('scheduled_at').limit(6),
      client.from('social_accounts').select('id, platform').eq('org_id', org.id),
      client.from('fans').select('id', { count: 'exact', head: true }).eq('org_id', org.id).is('unsubscribed_at', null),
      client.from('approvals').select('id', { count: 'exact', head: true }).eq('org_id', org.id).eq('status', 'pending'),
      client.from('tasks').select('id', { count: 'exact', head: true }).eq('org_id', org.id).in('status', ['open', 'in_progress', 'waiting']).lt('due_at', start),
      client.from('recordings').select('id, title').eq('org_id', org.id).limit(2000),
      client.from('releases').select('id', { count: 'exact', head: true }).eq('org_id', org.id),
      client.from('posts').select('id', { count: 'exact', head: true }).eq('org_id', org.id),
      client
        .from('engine_notes')
        .select('kind, for_date, title, lines')
        .eq('org_id', org.id)
        .gte('for_date', addDays(dayKey(new Date(), timeZone), -7))
        .order('for_date', { ascending: false })
        .limit(10),
    ])
    const next = rows<NextRelease>(upcoming)[0] ?? null
    let stepsDone = 0
    let stepsTotal = 0
    let signups = 0
    if (next) {
      const [steps, joined] = await Promise.all([
        client.from('launch_steps').select('task_id').eq('release_id', next.id),
        client.from('fans').select('id', { count: 'exact', head: true }).eq('source_release_id', next.id),
      ])
      const ids = rows<{ task_id: string | null }>(steps).flatMap((s) => (s.task_id ? [s.task_id] : []))
      stepsTotal = stepsFor(next.release_type).length
      if (ids.length) stepsDone = rows<{ id: string }>(await client.from('tasks').select('id').in('id', ids).eq('status', 'done')).length
      signups = joined.count ?? 0
    }
    // Numbers come from the loaded distributor reports; nobody may have loaded one yet.
    let overview: Overview | null = null
    let countries: SongCountry[] = []
    try {
      const o = await client.rpc('stats_overview', { p_org: org.id })
      if (!o.error && o.data) {
        overview = o.data as Overview
        const judge = judgeMonth(overview)
        if (judge) {
          const c = await client.rpc('stats_song_countries', { p_org: org.id, p_month: `${judge}-01` })
          if (!c.error && Array.isArray(c.data)) countries = c.data as SongCountry[]
        }
      }
    } catch {
      overview = null
    }
    return {
      next,
      stepsDone,
      stepsTotal,
      signups,
      posts: rows<Post>(posts),
      accounts: rows<Pick<SocialAccount, 'id' | 'platform'>>(accounts),
      overview,
      countries,
      titles: new Map(rows<{ id: string; title: string }>(recordings).map((r) => [r.id, r.title])),
      fans: fans.count ?? 0,
      decisions: approvals.count ?? 0,
      overdue: overdue.count ?? 0,
      releases: releaseCount.count ?? 0,
      allPosts: postCount.count ?? 0,
      notes: notes.error ? [] : rows<EngineNote>(notes),
    }
  }, `${org.id}:${today}`)

  // The Daily Manager's morning checks: once a day, when a label admin opens the app.
  const [dailyAdded, setDailyAdded] = useState(0)
  const reloadHome = home.reload
  useEffect(() => {
    if (me.role !== 'label_admin') return
    const key = `fyba-os.daily.${org.id}.${today}`
    try {
      if (window.localStorage.getItem(key)) return
      window.localStorage.setItem(key, '1')
    } catch {
      // ignore: the database only runs it once a day anyway
    }
    void db()
      .rpc('run_daily_checks', { p_org: org.id })
      .then(({ data: added, error }) => {
        if (!error && typeof added === 'number' && added > 0) {
          setDailyAdded(added)
          reloadHome()
        }
      })
  }, [me.role, org.id, today, reloadHome])

  const data = home.data
  const judge = data?.overview ? judgeMonth(data.overview) : null
  const pushes = useMemo<Insight[]>(() => {
    if (!data?.overview || !judge) return []
    return insights(data.overview, data.countries, judge, (s) => (s.recording_id ? data.titles.get(s.recording_id) : undefined) ?? s.isrc).slice(0, 3)
  }, [data, judge])

  const greetingName = me.email.split('@')[0] ?? ''

  return (
    <div className="grid gap-5">
      <header className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <p className="text-muted">
          {new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone }).format(now)} ·{' '}
          <span className="font-semibold text-ink">{org.name}</span>
        </p>
        <AskBar />
      </header>

      {!data ? (
        home.error ? <p className="text-danger">{home.error}</p> : <Loading />
      ) : (
        <>
          <EngineNotes notes={data.notes} today={today} />
          <GettingStarted data={data} orgId={org.id} hasArtist={artists.some((a) => !a.is_label_brand)} />
          <ReleaseHero data={data} today={today} artistName={data.next ? (artistById.get(data.next.artist_id)?.name ?? '') : ''} />

          <div className="grid gap-5 md:grid-cols-[1.5fr_1fr]">
            <TodaysPosts posts={data.posts} accounts={data.accounts} timeZone={timeZone} />
            <NeedsPush pushes={pushes} hasNumbers={Boolean(data.overview?.months.length)} month={judge} />
          </div>

          <div className="grid gap-5 md:grid-cols-[1.5fr_1fr]">
            <AskCard />
            <ThisMonth data={data} judge={judge} seesBooks={seesBooks} />
          </div>

          {dailyAdded ? (
            <a href="#/today" className="card flex items-center justify-between px-5 py-4 hover:border-line-strong">
              <span>
                <span className="eyebrow mr-2">Daily Manager</span>
                Added {dailyAdded} {dailyAdded === 1 ? 'thing' : 'things'} to your tasks this morning.
              </span>
              <ArrowRight size={14} className="text-muted" />
            </a>
          ) : null}
          {data.decisions || data.overdue ? (
            <a href="#/today" className="card flex items-center justify-between px-5 py-4 hover:border-line-strong">
              <span>
                {[data.decisions ? `${data.decisions} waiting on a decision` : '', data.overdue ? `${data.overdue} overdue` : ''].filter(Boolean).join(' · ')}
              </span>
              <span className="flex items-center gap-1 text-sm text-muted">
                Tasks <ArrowRight size={14} />
              </span>
            </a>
          ) : null}
        </>
      )}
      <span className="sr-only">Signed in as {greetingName}</span>
    </div>
  )
}

function AskBar() {
  const [q, setQ] = useState('')
  return (
    <form
      className="flex w-full items-center gap-2 rounded-full border border-line bg-raised py-1.5 pl-4 pr-1.5 md:max-w-md"
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        if (q.trim()) sendToAsk(q.trim())
        else window.location.hash = '#/ask'
      }}
    >
      <MessageCircle size={16} className="flex-none text-accent" aria-hidden="true" />
      <input
        className="min-w-0 flex-1 bg-transparent py-1 text-[0.95rem] outline-none placeholder:text-faint"
        placeholder="Ask anything: royalties, splits, registering a song"
        aria-label="Ask Fyba"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <button type="submit" className="btn btn-primary min-h-0 rounded-full px-3 py-1.5 text-sm">
        Ask
      </button>
    </form>
  )
}

function Stat({ value, label, children }: { value: string; label: string; children?: ReactNode }) {
  return (
    <div>
      <p className="text-[1.9rem] font-bold leading-none tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted">{label}</p>
      {children}
    </div>
  )
}

function ReleaseHero({ data, today, artistName }: { data: HomeData; today: string; artistName: string }) {
  const next = data.next
  if (!next || !next.release_date) {
    return (
      <section className="card-glow grid gap-4 p-6 sm:grid-cols-[8rem_1fr] sm:items-center">
        <div className="art-a aspect-square w-24 rounded-xl sm:w-32" aria-hidden="true" />
        <div>
          <p className="eyebrow">Next release</p>
          <h1 className="mt-1 text-[1.75rem] font-bold">Nothing coming up yet</h1>
          <p className="mt-1 text-muted">Add your next song with its date, and the plan, pitch and posts build around it.</p>
          <a className="btn btn-primary mt-4" href="#/catalog">
            Add a release
          </a>
        </div>
      </section>
    )
  }
  const days = daysBetween(today, next.release_date)
  const art = artworkPublicUrl(next.artwork_small_path)
  const pitch = canPitch(next.release_type) ? pitchWindow(next.release_date, today) : null
  const date = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${next.release_date}T00:00:00Z`))
  const progress = data.stepsTotal ? Math.round((100 * data.stepsDone) / data.stepsTotal) : 0
  return (
    <section className="card-glow grid gap-5 p-5 sm:grid-cols-[10.5rem_1fr] sm:p-6">
      {art ? (
        <img src={art} alt="" className="aspect-square w-28 rounded-xl object-cover sm:w-[10.5rem]" />
      ) : (
        <div className="art-a aspect-square w-28 rounded-xl sm:w-[10.5rem]" aria-hidden="true" />
      )}
      <div className="min-w-0">
        <p className="eyebrow">Next release</p>
        <h1 className="mt-1 truncate text-[2.1rem] font-bold leading-tight sm:text-[2.4rem]">{next.title}</h1>
        <p className="text-muted">{[artistName, RELEASE_TYPES[next.release_type] ?? '', `Out ${date}`].filter(Boolean).join(' · ')}</p>
        <div className="mt-5 flex flex-wrap items-end gap-x-8 gap-y-4">
          <Stat value={String(days)} label={days === 1 ? 'day to go' : 'days to go'} />
          <Stat value={`${data.stepsDone}/${data.stepsTotal}`} label="launch steps">
            <div className="mt-2 h-1.5 w-36 overflow-hidden rounded-full bg-hover">
              <div className="h-full rounded-full bg-accent" style={{ width: `${progress}%` }} />
            </div>
          </Stat>
          <Stat value={count(data.signups)} label="sign-ups" />
          <div className="flex w-full items-center justify-between gap-3 rounded-xl bg-hover px-4 py-2.5 lg:ml-auto lg:w-auto">
            {pitch?.state === 'open' ? (
              <>
                <span>
                  <span className="block font-semibold">Spotify pitch</span>
                  <span className="block text-xs text-muted">closes in {pitch.daysLeft} {pitch.daysLeft === 1 ? 'day' : 'days'}</span>
                </span>
                <a className="btn btn-primary min-h-0 py-2" href={`#/catalog/${next.id}/launch`}>
                  Write it
                </a>
              </>
            ) : data.stepsTotal && data.stepsDone === 0 ? (
              <>
                <span className="font-semibold">No plan yet</span>
                <a className="btn btn-primary min-h-0 py-2" href={`#/catalog/${next.id}/launch`}>
                  Make the plan
                </a>
              </>
            ) : (
              <>
                <span className="font-semibold">Launch page</span>
                <a className="btn btn-primary min-h-0 py-2" href={`#/catalog/${next.id}/launch`}>
                  Open
                </a>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

/** What the engine wrote this morning, and on Mondays the week just gone. */
function EngineNotes({ notes, today }: { notes: EngineNote[]; today: string }) {
  const morning = notes.find((n) => n.kind === 'morning' && n.for_date >= addDays(today, -1))
  const weekly = notes.find((n) => n.kind === 'weekly')
  if (!morning && !weekly) return null
  return (
    <div className={`grid gap-5 ${morning && weekly ? 'md:grid-cols-2' : ''}`}>
      {[morning, weekly].map((note) =>
        note ? (
          <section key={note.kind} className="card p-5">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-[0.95rem] font-semibold">
                <Sparkles size={16} className="text-accent" aria-hidden="true" />
                {note.title}
              </h2>
              <span className="text-sm text-muted">{note.kind === 'morning' ? 'from the engine' : 'Monday report'}</span>
            </div>
            <ul className="grid gap-2">
              {note.lines.map((line, i) => (
                <li key={i}>
                  {line.href ? (
                    <a href={line.href} className="flex items-center justify-between gap-3 hover:text-accent">
                      <span>{line.text}</span>
                      <ArrowRight size={15} className="shrink-0 text-muted" aria-hidden="true" />
                    </a>
                  ) : (
                    <span>{line.text}</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ) : null,
      )}
    </div>
  )
}

function Card({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="card p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-[0.95rem] font-semibold">{title}</h2>
        {aside ? <span className="text-sm text-muted">{aside}</span> : null}
      </div>
      {children}
    </section>
  )
}

function TodaysPosts({ posts, accounts, timeZone }: { posts: Post[]; accounts: HomeData['accounts']; timeZone: string }) {
  const platformOf = new Map(accounts.map((a) => [a.id, a.platform]))
  if (!posts.length) {
    return (
      <Card title="Today's posts">
        <div className="grid gap-3 sm:grid-cols-3">
          {ARTS.map((art, i) => (
            <div key={art} className={`${art} flex aspect-[3/4] items-end rounded-xl p-3 opacity-35`} aria-hidden="true">
              <span className="h-2 w-2/3 rounded-full bg-white/70" style={{ width: `${60 - i * 12}%` }} />
            </div>
          ))}
        </div>
        <p className="mt-4 text-muted">Nothing planned for today.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <a className="btn btn-primary" href="#/ask/social">
            <Sparkles size={16} /> Plan posts
          </a>
          <a className="btn btn-quiet" href="#/memes">
            Make a meme
          </a>
          <a className="btn btn-quiet" href="#/posts">
            Write a post
          </a>
        </div>
      </Card>
    )
  }
  return (
    <Card title="Today's posts" aside={<a href="#/posts">All posts</a>}>
      <div className="grid grid-cols-3 gap-3">
        {posts.slice(0, 3).map((p, i) => {
          const platforms = [...new Set(p.account_ids.map((id) => platformOf.get(id)).filter((x): x is SocialPlatform => Boolean(x)))]
          return (
            <a key={p.id} href="#/posts" className="block">
              <div className={`${ARTS[i % 3]} relative flex aspect-[3/4] items-end rounded-xl p-3`}>
                <span className="absolute left-2 top-2 rounded-full bg-black/45 px-2 py-0.5 text-[0.7rem] font-semibold text-white">
                  {platforms.map((pl) => PLATFORM_NAMES[pl]).join(', ') || 'Post'}
                </span>
                <span className="line-clamp-3 text-sm font-semibold text-white [text-shadow:0_1px_8px_rgb(0_0_0/0.5)]">{p.caption.split('\n')[0]}</span>
              </div>
              <p className="mt-2 text-xs font-semibold">{p.scheduled_at ? formatClock(new Date(p.scheduled_at), timeZone) : 'Not timed'}</p>
            </a>
          )
        })}
      </div>
    </Card>
  )
}

function NeedsPush({ pushes, hasNumbers, month }: { pushes: Insight[]; hasNumbers: boolean; month: string | null }) {
  return (
    <Card title="Needs a push" aside={month ? `from ${monthLabel(month)}` : undefined}>
      {!hasNumbers ? (
        <div>
          <p className="text-muted">Load your Symphonic report and this shows which songs are slowing, growing or catching on somewhere new.</p>
          <a className="btn btn-quiet mt-3" href="#/catalog/numbers">
            Load numbers
          </a>
        </div>
      ) : !pushes.length ? (
        <p className="text-muted">Nothing stands out this month.</p>
      ) : (
        <ul className="rows">
          {pushes.map((p, i) => (
            <li key={p.key} className="flex items-center gap-3 py-3 first:pt-0">
              <span className={`${ARTS[i % 3]} h-10 w-10 flex-none rounded-lg`} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{p.title}</span>
                <span className="block truncate text-xs text-muted">{p.detail}</span>
              </span>
              <a className="btn btn-quiet min-h-0 flex-none px-3 py-1.5 text-sm" href={p.kind === 'stalled' || p.kind === 'new_flat' ? '#/memes' : '#/ask/social'}>
                {p.kind === 'stalled' || p.kind === 'new_flat' ? 'Boost' : 'Ride it'}
              </a>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function AskCard() {
  const starters = ['How do I get paid in the UK?', 'What is a mechanical?', 'Write my Spotify pitch']
  return (
    <Card title="Ask Fyba" aside="music-business expert">
      <p className="text-muted">Royalties, registration, deals, pitching. Ask it like you&apos;d ask a mentor who knows the business.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {starters.map((s) => (
          <button key={s} type="button" className="chip" onClick={() => sendToAsk(s)}>
            {s}
          </button>
        ))}
      </div>
    </Card>
  )
}

function ThisMonth({ data, judge, seesBooks }: { data: HomeData; judge: string | null; seesBooks: boolean }) {
  const month = judge ? data.overview?.months.find((m) => m.month === judge) : undefined
  const before = judge ? data.overview?.months.find((m) => m.month === addDays(`${judge}-01`, -1).slice(0, 7)) : undefined
  const change = month && before && before.units > 0 ? Math.round((100 * (month.units - before.units)) / before.units) : null
  return (
    <Card title={judge ? monthLabel(judge) : 'This month'} aside={judge ? 'from Symphonic' : undefined}>
      <div className="grid grid-cols-2 gap-3">
        <Tile value={month ? count(month.units) : '–'} label={change === null ? 'plays' : `plays · ${change >= 0 ? '+' : ''}${change}%`} />
        <Tile value={seesBooks && month ? formatMoney(Math.round(month.revenue * 100), 'USD') : '–'} label="earned" />
        <Tile value={count(data.fans)} label="fans on your list" />
        <Tile value={String(data.posts.length)} label="posts today" />
      </div>
    </Card>
  )
}

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-xl bg-hover px-4 py-3">
      <p className="text-2xl font-bold tabular-nums">{value}</p>
      <p className="text-xs text-muted">{label}</p>
    </div>
  )
}

/** A new label's first steps, each a link to the screen that does it. Hides once done or dismissed. */
function GettingStarted({ data, orgId, hasArtist }: { data: HomeData; orgId: string; hasArtist: boolean }) {
  const ai = useAgentSetup()
  const key = `fyba-os.started.${orgId}`
  const [hidden, setHidden] = useState(() => {
    try {
      return window.localStorage.getItem(key) === '1'
    } catch {
      return false
    }
  })
  const steps = [
    { done: hasArtist, label: 'Add your artist', href: '#/artists' },
    { done: data.releases > 0, label: 'Add a song or release', href: '#/catalog' },
    { done: data.allPosts > 0, label: 'Plan your posts', href: '#/tools/plan' },
    { done: data.accounts.length > 0, label: 'Add your social accounts', href: '#/posts' },
    { done: Boolean(data.overview?.months.length), label: 'Load your Symphonic numbers', href: '#/catalog/numbers' },
    { done: ai === 'ready', label: 'Turn on the AI helpers', href: '#/settings' },
  ]
  const left = steps.filter((s) => !s.done).length
  if (hidden || left === 0 || (left <= 2 && data.releases > 0)) return null
  return (
    <section className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="eyebrow">Get set up</p>
          <h2 className="mt-1 text-lg">
            {steps.length - left} of {steps.length} done
          </h2>
        </div>
        <button
          type="button"
          className="text-muted hover:text-ink"
          aria-label="Hide setup steps"
          onClick={() => {
            setHidden(true)
            try {
              window.localStorage.setItem(key, '1')
            } catch {
              // nothing to keep
            }
          }}
        >
          <X size={18} />
        </button>
      </div>
      <ol className="mt-3 grid gap-2 sm:grid-cols-2">
        {steps.map((s) => (
          <li key={s.label}>
            <a href={s.href} className={`flex items-center gap-2.5 rounded-lg px-3 py-2 hover:bg-sunken ${s.done ? 'text-muted line-through' : ''}`}>
              <span className={`grid size-5 flex-none place-content-center rounded-full border ${s.done ? 'border-accent bg-accent text-on-accent' : 'border-line-strong'}`}>
                {s.done ? <Check size={12} /> : null}
              </span>
              {s.label}
            </a>
          </li>
        ))}
      </ol>
      <a href="#/tools" className="mt-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
        Templates, calculators and the content planner work right now <ArrowRight size={14} />
      </a>
    </section>
  )
}

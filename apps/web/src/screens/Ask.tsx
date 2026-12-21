import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowUp, BookOpen, RotateCcw, Square } from 'lucide-react'
import { BackLink, ErrorNote } from '../components/ui'
import { AGENT_KINDS, agentInfo, isAgentKind, MAX_CONTEXT_CHARS, MAX_TURNS, MAX_TURN_CHARS, type AgentKind } from '../lib/agents'
import { askAgent, useAgentSetup, type Turn } from '../lib/agentClient'
import { NotSetUp } from '../lib/api'
import { GUIDES, guideById, searchGuides, type Guide } from '../lib/guides'
import { useWorkspace } from '../workspace'
import { useLoad } from '../lib/hooks'
import { db } from '../lib/supabase'
import { insights, judgeMonth, monthLabel, type Overview, type SongCountry } from '../lib/insights'
import { formatMoney } from '../lib/money'

const PENDING_KEY = 'fyba-os.ask-pending'
const historyKey = (orgId: string, kind: AgentKind) => `fyba-os.ask.${orgId}.${kind}`

/** Home's ask bar leaves the question here, then opens Ask. */
export function sendToAsk(question: string) {
  try {
    window.sessionStorage.setItem(PENDING_KEY, question)
  } catch {
    // ignore
  }
  window.location.hash = '#/ask'
}

function takePending(): string {
  try {
    const q = window.sessionStorage.getItem(PENDING_KEY) ?? ''
    window.sessionStorage.removeItem(PENDING_KEY)
    return q
  } catch {
    return ''
  }
}

function loadHistory(key: string): Turn[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) ?? '[]') as Turn[]
    return Array.isArray(parsed) ? parsed.filter((t) => t && (t.role === 'user' || t.role === 'assistant') && typeof t.content === 'string') : []
  } catch {
    return []
  }
}

function saveHistory(key: string, turns: Turn[]) {
  try {
    window.localStorage.setItem(key, JSON.stringify(turns.slice(-MAX_TURNS)))
  } catch {
    // full or private: the chat still works, it just won't be remembered
  }
}

export function AskScreen({ params }: { params: string[] }) {
  if (params[0] === 'guide' && params[1]) {
    const guide = guideById(params[1])
    if (guide) return <GuidePage guide={guide} />
  }
  const kind: AgentKind = isAgentKind(params[0]) ? params[0] : 'expert'
  return <AskHome key={kind} kind={kind} />
}

/** What the helper should know about this label, read fresh from the app. */
function useLabelContext(kind: AgentKind): string {
  const { org, artists, me } = useWorkspace()
  const extra = useLoad<string>(async () => {
    const client = db()
    const lines: string[] = []
    const today = new Date().toISOString().slice(0, 10)
    const upcoming = await client
      .from('releases')
      .select('title, release_type, release_date, link_live')
      .eq('org_id', org.id)
      .gte('release_date', today)
      .order('release_date')
      .limit(3)
    for (const r of (upcoming.data ?? []) as { title: string; release_type: string; release_date: string; link_live: boolean }[]) {
      lines.push(`Coming up: “${r.title}” (${r.release_type}) out ${r.release_date}${r.link_live ? ', smart link live' : ''}.`)
    }
    if (kind === 'growth' || kind === 'social' || kind === 'manager') {
      const o = await client.rpc('stats_overview', { p_org: org.id })
      const overview = (o.error ? null : o.data) as Overview | null
      const judge = overview ? judgeMonth(overview) : null
      if (overview && judge) {
        const recs = await client.from('recordings').select('id, title').eq('org_id', org.id).limit(2000)
        const titles = new Map(((recs.data ?? []) as { id: string; title: string }[]).map((r) => [r.id, r.title]))
        const c = await client.rpc('stats_song_countries', { p_org: org.id, p_month: `${judge}-01` })
        const found = insights(overview, (c.error ? [] : (c.data as SongCountry[])) ?? [], judge, (s) => (s.recording_id ? titles.get(s.recording_id) : undefined) ?? s.isrc)
        const month = overview.months.find((m) => m.month === judge)
        if (month) lines.push(`Distributor numbers for ${monthLabel(judge)}: ${Math.round(month.units)} plays.`)
        const top = [...overview.songs].sort((a, b) => (b.series[judge] ?? 0) - (a.series[judge] ?? 0)).slice(0, 5)
        if (top.length) lines.push(`Top songs that month: ${top.map((s) => `${(s.recording_id && titles.get(s.recording_id)) || s.isrc} (${Math.round(s.series[judge] ?? 0)})`).join(', ')}.`)
        for (const f of found.slice(0, 5)) lines.push(`Finding: ${f.title} ${f.detail}`)
        const countries = [...overview.countries].sort((a, b) => b.units - a.units).slice(0, 5)
        if (countries.length) lines.push(`Top countries all time: ${countries.map((c2) => c2.country).join(', ')}.`)
      }
    }
    if (kind === 'deals') {
      const rates = await client.from('rates').select('name, unit, currency, price_cents, floor_cents').eq('org_id', org.id).eq('active', true).order('position')
      const list = (rates.data ?? []) as { name: string; unit: string; currency: string; price_cents: number; floor_cents: number | null }[]
      if (list.length) {
        lines.push('Rate card:')
        for (const r of list) lines.push(`- ${r.name}: ${formatMoney(r.price_cents, r.currency)} per ${r.unit}${r.floor_cents ? ` (floor ${formatMoney(r.floor_cents, r.currency)})` : ''}`)
      } else {
        lines.push('No rate card saved yet.')
      }
    }
    return lines.join('\n')
  }, `${org.id}:${kind}`)
  return useMemo(
    () =>
      [
        `Label: ${org.name}. Home time zone ${org.home_timezone}, currency ${org.base_currency}.`,
        artists.length ? `Artists: ${artists.map((a) => a.name).join(', ')}.` : '',
        `The person asking is a ${me.role.replace(/_/g, ' ')} on the label.`,
        extra.data ?? '',
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, MAX_CONTEXT_CHARS),
    [org, artists, me.role, extra.data],
  )
}

function AskHome({ kind }: { kind: AgentKind }) {
  const { org } = useWorkspace()
  const info = agentInfo(kind)
  const setup = useAgentSetup()
  const context = useLabelContext(kind)
  const key = historyKey(org.id, kind)
  const [turns, setTurns] = useState<Turn[]>(() => loadHistory(key))
  const [draft, setDraft] = useState('')
  const [answer, setAnswer] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [offline, setOffline] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const busy = answer !== null

  useEffect(() => {
    saveHistory(key, turns)
  }, [key, turns])
  // Braces matter: newer browsers return a promise from scrollIntoView, and
  // React would try to call it as the effect's cleanup when the screen closes.
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [turns.length, answer])

  async function send(question: string) {
    const text = question.trim().slice(0, MAX_TURN_CHARS)
    if (!text || busy) return
    setError(null)
    setDraft('')
    if (setup !== 'ready') {
      setOffline(text)
      return
    }
    setOffline(null)
    // Keep the conversation short enough to send, always starting with the person.
    let history = [...turns, { role: 'user' as const, content: text }].slice(-MAX_TURNS)
    if (history[0]?.role === 'assistant') history = history.slice(1)
    setTurns(history)
    setAnswer('')
    const controller = new AbortController()
    abort.current = controller
    try {
      const full = await askAgent(kind, history, context, setAnswer, controller.signal)
      setTurns([...history, { role: 'assistant', content: full || '(No answer.)' }])
    } catch (err) {
      if (err instanceof NotSetUp) {
        setOffline(text)
      } else if ((err as Error).name !== 'AbortError') {
        setError((err as Error).message)
      }
      setTurns(history.slice(0, -1))
      setDraft(text)
    } finally {
      setAnswer(null)
      abort.current = null
    }
  }

  function stop() {
    const partial = answer
    abort.current?.abort()
    if (partial) setTurns((t) => [...t, { role: 'assistant', content: `${partial}\n\n(Stopped.)` }])
  }

  useEffect(() => {
    if (setup === 'checking') return
    const pending = takePending()
    if (pending && kind === 'expert') void send(pending)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setup === 'checking'])

  return (
    <div>
      <p className="eyebrow">Ask Fyba</p>
      <h1 className="mt-1 text-[1.9rem]">{info.name === 'Ask Fyba' ? 'The music-business expert' : info.name}</h1>
      <p className="mt-1 text-muted">{info.blurb}</p>

      <nav aria-label="Helpers" className="-mx-1 mt-5 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
        {AGENT_KINDS.map(agentInfo).map((a) => (
          <a key={a.kind} href={`#/ask/${a.kind}`} aria-pressed={a.kind === kind} className="chip shrink-0">
            {a.name}
          </a>
        ))}
      </nav>

      <div className="mt-6 grid gap-4">
        {turns.map((t, i) => (
          <Bubble key={i} turn={t} />
        ))}
        {answer !== null ? <Bubble turn={{ role: 'assistant', content: answer || '…' }} live /> : null}
        {offline ? <OfflineAnswer question={offline} /> : null}
        <div ref={end} />
      </div>

      {!turns.length && answer === null && !offline ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {info.starters.map((s) => (
            <button key={s} type="button" className="chip" onClick={() => void send(s)}>
              {s}
            </button>
          ))}
        </div>
      ) : null}

      <ErrorNote message={error} />

      <form
        className="card sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-10 mt-5 flex items-end gap-2 p-2 md:bottom-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          void send(draft)
        }}
      >
        <textarea
          className="input min-h-[2.75rem] flex-1 resize-none border-0 bg-transparent"
          rows={1}
          value={draft}
          maxLength={MAX_TURN_CHARS}
          placeholder={info.placeholder}
          aria-label={info.placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void send(draft)
            }
          }}
        />
        {busy ? (
          <button type="button" className="btn btn-quiet h-11 w-11 p-0" onClick={stop} aria-label="Stop">
            <Square size={16} />
          </button>
        ) : (
          <button type="submit" className="btn btn-primary h-11 w-11 p-0" disabled={!draft.trim()} aria-label="Ask">
            <ArrowUp size={18} />
          </button>
        )}
      </form>
      {turns.length ? (
        <p className="mt-2 text-right">
          <button type="button" className="btn btn-ghost text-sm" onClick={() => setTurns([])} disabled={busy}>
            <RotateCcw size={14} /> New conversation
          </button>
        </p>
      ) : null}
      {setup === 'off' ? (
        <p className="mt-3 text-sm text-muted">
          Answers come from the guides for now. <a className="underline" href="#/settings">Add your Claude key</a> to ask anything.
        </p>
      ) : null}

      <GuideList title="Guides" guides={GUIDES.filter((g) => !g.book)} />
      <GuideList title="Playbooks from the books" guides={GUIDES.filter((g) => g.book)} />
    </div>
  )
}

function GuideList({ title, guides }: { title: string; guides: Guide[] }) {
  return (
    <section className="mt-12">
      <h2 className="flex items-center gap-2 text-lg">
        <BookOpen size={18} className="text-accent" /> {title}
      </h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {guides.map((g) => (
          <a key={g.id} href={`#/ask/guide/${g.id}`} className="card block p-4 hover:border-line-strong">
            <span className="block font-semibold">{g.title}</span>
            <span className="mt-0.5 block text-sm text-muted">{g.summary}</span>
            {g.book ? <span className="mt-2 block text-xs text-faint">On the subject of {g.book.author}, {g.book.edition}</span> : null}
          </a>
        ))}
      </div>
    </section>
  )
}

function Bubble({ turn, live = false }: { turn: Turn; live?: boolean }) {
  if (turn.role === 'user') {
    return <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-hover px-4 py-2.5">{turn.content}</div>
  }
  return (
    <div className="card max-w-full px-4 py-3" aria-live={live ? 'polite' : undefined}>
      <Markdown text={turn.content} />
    </div>
  )
}

function OfflineAnswer({ question }: { question: string }) {
  const hits = searchGuides(question)
  return (
    <div className="grid gap-3">
      <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-hover px-4 py-2.5">{question}</div>
      <div className="card px-4 py-3">
        {hits.length ? (
          <>
            <p className="text-sm text-muted">From the guides:</p>
            {hits.map((h) => (
              <div key={`${h.guide.id}:${h.section.heading}`} className="mt-3">
                <a href={`#/ask/guide/${h.guide.id}`} className="font-semibold hover:underline">
                  {h.guide.title}: {h.section.heading}
                </a>
                <ul className="mt-1 ml-5 list-disc text-[0.95rem]">
                  {h.section.points.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            ))}
          </>
        ) : (
          <p>The guides don&apos;t cover that yet. Add your Claude key in Settings and Ask Fyba can answer anything.</p>
        )}
      </div>
    </div>
  )
}

function GuidePage({ guide }: { guide: Guide }) {
  return (
    <div>
      <BackLink href="#/ask">Ask Fyba</BackLink>
      <p className="eyebrow mt-4">Guide</p>
      <h1 className="mt-1 text-[1.9rem]">{guide.title}</h1>
      <p className="mt-1 text-muted">{guide.summary}</p>
      {guide.book ? (
        <p className="mt-2 text-sm text-faint">
          Covers the subject of {guide.book.author}, <span className="italic">{guide.book.title}</span>, {guide.book.edition}. Written in our own words.
        </p>
      ) : null}
      <div className="mt-6 grid gap-4">
        {guide.sections.map((s) => (
          <section key={s.heading} className="card p-5">
            <h2 className="text-lg">{s.heading}</h2>
            <ul className="mt-2 ml-5 list-disc space-y-1.5">
              {s.points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <div className="mt-6 flex flex-wrap gap-2">
        {guide.asks.map((q) => (
          <button key={q} type="button" className="chip" onClick={() => sendToAsk(q)}>
            {q}
          </button>
        ))}
      </div>
      <p className="mt-8 text-sm text-faint">General guidance, not legal advice. Rules change; check with the society or a music lawyer before you rely on it.</p>
    </div>
  )
}

/** A small, safe Markdown reader for answers: paragraphs, lists, headings, bold, italics and code. No HTML. */
export function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = []
  const lines = text.replace(/\r/g, '').split('\n')
  let list: { ordered: boolean; items: string[] } | null = null
  let para: string[] = []
  let code: string[] | null = null
  const flushPara = () => {
    if (para.length) blocks.push(<p key={blocks.length}>{inline(para.join(' '))}</p>)
    para = []
  }
  const flushList = () => {
    if (!list) return
    const items = list.items.map((it, i) => <li key={i}>{inline(it)}</li>)
    blocks.push(
      list.ordered ? (
        <ol key={blocks.length} className="ml-5 list-decimal space-y-1">
          {items}
        </ol>
      ) : (
        <ul key={blocks.length} className="ml-5 list-disc space-y-1">
          {items}
        </ul>
      ),
    )
    list = null
  }
  for (const raw of lines) {
    if (raw.trim().startsWith('```')) {
      if (code) {
        blocks.push(
          <pre key={blocks.length} className="overflow-x-auto rounded-lg bg-sunken p-3 text-sm">
            {code.join('\n')}
          </pre>,
        )
        code = null
      } else {
        flushPara()
        flushList()
        code = []
      }
      continue
    }
    if (code) {
      code.push(raw)
      continue
    }
    const line = raw.trimEnd()
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line)
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    const heading = /^#{1,4}\s+(.*)$/.exec(line)
    if (!line.trim()) {
      flushPara()
      flushList()
    } else if (heading) {
      flushPara()
      flushList()
      blocks.push(
        <p key={blocks.length} className="font-semibold">
          {inline(heading[1] ?? '')}
        </p>,
      )
    } else if (bullet || numbered) {
      flushPara()
      const ordered = Boolean(numbered)
      if (list && list.ordered !== ordered) flushList()
      if (!list) list = { ordered, items: [] }
      list.items.push((bullet ?? numbered)![1] ?? '')
    } else if (list && /^\s{2,}\S/.test(raw)) {
      list.items[list.items.length - 1] += ` ${line.trim()}`
    } else {
      flushList()
      para.push(line.trim())
    }
  }
  if (code) blocks.push(<pre key={blocks.length} className="overflow-x-auto rounded-lg bg-sunken p-3 text-sm">{(code as string[]).join('\n')}</pre>)
  flushPara()
  flushList()
  return <div className="grid gap-2.5 leading-relaxed">{blocks}</div>
}

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  const pattern = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`)/g
  let last = 0
  for (const match of text.matchAll(pattern)) {
    const at = match.index ?? 0
    if (at > last) out.push(text.slice(last, at))
    const token = match[0]
    if (token.startsWith('**')) out.push(<strong key={at}>{token.slice(2, -2)}</strong>)
    else if (token.startsWith('`')) out.push(<code key={at} className="rounded bg-sunken px-1 text-[0.9em]">{token.slice(1, -1)}</code>)
    else out.push(<em key={at}>{token.slice(1, -1)}</em>)
    last = at + token.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

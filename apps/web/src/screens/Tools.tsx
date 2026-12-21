// Tools that work the moment a label signs up: a content planner, fill-in
// documents and money calculators. No API keys or connected accounts needed.
import { useMemo, useState, type ReactNode } from 'react'
import { Calculator, CalendarDays, Copy, Download, FileText, Printer } from 'lucide-react'
import { BackLink, Button, ErrorNote, Field, Note, PageHeader } from '../components/ui'
import { money, playsFor, recoupment, showBudget, splitAmount, STREAM_RATES, streamEarnings, type Share, type StreamLine } from '../lib/calculators'
import { buildPlan, niceDate, offsetLabel, type PlanInput } from '../lib/contentPlan'
import { useAction, useLoad } from '../lib/hooks'
import { PLATFORM_NAMES, type SocialPlatform } from '../lib/posting'
import { managesArtist } from '../lib/roles'
import { db, ok, rows } from '../lib/supabase'
import { TEMPLATES, templateById, templateFileName, type Template } from '../lib/templates'
import { useWorkspace } from '../workspace'

const CALCS = [
  { id: 'streams', title: 'Streaming earnings', blurb: 'What a number of plays pays, and plays needed for a target.' },
  { id: 'split', title: 'Split a payment', blurb: 'Share income between writers, producers or the team.' },
  { id: 'recoup', title: 'Advance payback', blurb: 'How long an advance takes to earn back at your royalty.' },
  { id: 'show', title: 'Show budget', blurb: 'What a show leaves after travel, hotel, band and commission.' },
] as const

export function ToolsScreen({ params }: { params: string[] }) {
  if (params[0] === 'plan') return <Planner />
  if (params[0] === 'doc') {
    const t = templateById(params[1])
    if (t) return <TemplatePage template={t} />
  }
  if (params[0] === 'calc') {
    if (params[1] === 'streams') return <StreamsCalc />
    if (params[1] === 'split') return <SplitCalc />
    if (params[1] === 'recoup') return <RecoupCalc />
    if (params[1] === 'show') return <ShowCalc />
  }
  return (
    <div>
      <PageHeader title="Tools">Ready to use. No keys or accounts needed.</PageHeader>
      <a href="#/tools/plan" className="card card-glow flex items-center gap-4 p-5 hover:border-line-strong">
        <CalendarDays className="shrink-0 text-accent" size={28} aria-hidden="true" />
        <span>
          <span className="block font-semibold">Content planner</span>
          <span className="block text-sm text-muted">A day-by-day posting plan around a release, saved as drafts.</span>
        </span>
      </a>
      <Section icon={<FileText size={18} aria-hidden="true" />} title="Documents">
        {TEMPLATES.map((t) => (
          <Tile key={t.id} href={`#/tools/doc/${t.id}`} title={t.title} blurb={t.blurb} />
        ))}
      </Section>
      <Section icon={<Calculator size={18} aria-hidden="true" />} title="Calculators">
        {CALCS.map((c) => (
          <Tile key={c.id} href={`#/tools/calc/${c.id}`} title={c.title} blurb={c.blurb} />
        ))}
      </Section>
    </div>
  )
}

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="flex items-center gap-2 text-[0.9375rem]">
        <span className="text-accent">{icon}</span>
        {title}
      </h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">{children}</div>
    </section>
  )
}

function Tile({ href, title, blurb }: { href: string; title: string; blurb: string }) {
  return (
    <a href={href} className="card block p-4 hover:border-line-strong">
      <span className="block font-semibold">{title}</span>
      <span className="mt-1 block text-sm text-muted">{blurb}</span>
    </a>
  )
}

// -----------------------------------------------------------------------------
// Content planner
// -----------------------------------------------------------------------------
interface ReleaseRow {
  id: string
  title: string
  artist_id: string
  release_date: string | null
  link_slug: string | null
  link_live: boolean
}

const PLAN_PLATFORMS: SocialPlatform[] = ['tiktok', 'instagram', 'youtube', 'x', 'facebook', 'whatsapp_channel']
const PACES: { id: PlanInput['pace']; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'steady', label: 'Steady' },
  { id: 'push', label: 'Full push' },
]

function Planner() {
  const { org, artists, artistById, me, myLinks } = useWorkspace()
  const releases = useLoad<ReleaseRow[]>(
    async () =>
      rows<ReleaseRow>(
        await db().from('releases').select('id, title, artist_id, release_date, link_slug, link_live').eq('org_id', org.id).order('release_date', { ascending: false, nullsFirst: true }).limit(100),
      ),
    org.id,
  )
  const [releaseId, setReleaseId] = useState('')
  const release = releases.data?.find((r) => r.id === releaseId) ?? null
  const [title, setTitle] = useState('')
  const [artistName, setArtistName] = useState('')
  const [date, setDate] = useState('')
  const [platforms, setPlatforms] = useState<SocialPlatform[]>(['tiktok', 'instagram'])
  const [pace, setPace] = useState<PlanInput['pace']>('steady')
  const action = useAction()
  const [saved, setSaved] = useState(0)

  function pickRelease(id: string) {
    setReleaseId(id)
    const r = releases.data?.find((x) => x.id === id)
    if (r) {
      setTitle(r.title)
      setArtistName(artistById.get(r.artist_id)?.name ?? '')
      if (r.release_date) setDate(r.release_date)
    }
  }

  const link = release?.link_live && release.link_slug ? `${window.location.origin}/l/${release.link_slug}` : undefined
  const plan = useMemo(
    () => (title.trim() && date ? buildPlan({ title: title.trim(), artist: artistName.trim(), releaseDate: date, platforms, pace, link }) : []),
    [title, artistName, date, platforms, pace, link],
  )
  const artistId = release?.artist_id ?? artists.find((a) => a.name === artistName.trim())?.id ?? null
  const canSave = managesArtist(me.role, artistId, myLinks) || me.role === 'label_admin'

  async function saveDrafts() {
    setSaved(0)
    const items = plan.map((p) => ({
      org_id: org.id,
      artist_id: artistId,
      release_id: release?.id ?? null,
      caption: `${p.caption}\n\n[${PLATFORM_NAMES[p.platform]} · ${p.format}] ${p.idea}`,
      scheduled_at: new Date(`${p.day}T19:00:00`).toISOString(),
    }))
    const done = await action.run(async () => ok(await db().from('posts').insert(items)))
    if (done) setSaved(items.length)
  }

  function toggle(p: SocialPlatform) {
    setPlatforms((all) => (all.includes(p) ? all.filter((x) => x !== p) : [...all, p]))
  }

  return (
    <div>
      <BackLink href="#/tools">Tools</BackLink>
      <PageHeader title="Content planner">Pick a release and the platforms you use. You get a plan for two weeks either side of release day.</PageHeader>
      <div className="card grid gap-4 p-5">
        {releases.data?.length ? (
          <Field label="Release">
            <select className="input" value={releaseId} onChange={(e) => pickRelease(e.target.value)}>
              <option value="">Type it in below</option>
              {releases.data.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                  {r.release_date ? ` · ${r.release_date}` : ''}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Song title">
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Artist">
            <input className="input" value={artistName} onChange={(e) => setArtistName(e.target.value)} list="planner-artists" />
            <datalist id="planner-artists">
              {artists.map((a) => (
                <option key={a.id} value={a.name} />
              ))}
            </datalist>
          </Field>
          <Field label="Release date">
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <div role="group" aria-label="Platforms">
          <p className="mb-1.5 text-sm font-semibold">Platforms</p>
          <div className="flex flex-wrap gap-2">
            {PLAN_PLATFORMS.map((p) => (
              <button key={p} type="button" className="chip" aria-pressed={platforms.includes(p)} onClick={() => toggle(p)}>
                {PLATFORM_NAMES[p]}
              </button>
            ))}
          </div>
        </div>
        <div role="group" aria-label="Pace">
          <p className="mb-1.5 text-sm font-semibold">Pace</p>
          <div className="flex flex-wrap gap-2">
            {PACES.map((p) => (
              <button key={p.id} type="button" className="chip" aria-pressed={pace === p.id} onClick={() => setPace(p.id)}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {plan.length ? (
        <section className="mt-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[0.9375rem]">{plan.length} posts</h2>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void copyText(planText(plan))}>
                <Copy size={16} aria-hidden="true" /> Copy plan
              </Button>
              {canSave ? (
                <Button variant="primary" busy={action.busy} onClick={() => void saveDrafts()}>
                  Save as drafts
                </Button>
              ) : null}
            </div>
          </div>
          {saved ? <Note>Saved {saved} drafts. They&apos;re on Content, waiting for you to add the video and approve.</Note> : null}
          <ErrorNote message={action.error} />
          <ol className="mt-3 space-y-2">
            {plan.map((p, i) => (
              <li key={i} className="card grid gap-1 p-4 sm:grid-cols-[9rem_1fr]">
                <div>
                  <p className="text-sm font-semibold">{offsetLabel(p.offset)}</p>
                  <p className="text-sm text-faint">{niceDate(p.day)}</p>
                </div>
                <div>
                  <p className="text-sm">
                    <span className="font-semibold text-accent">{PLATFORM_NAMES[p.platform]}</span> · {p.format}
                  </p>
                  <p className="mt-0.5 text-sm text-muted">{p.idea}</p>
                  <p className="mt-1 whitespace-pre-line text-sm">“{p.caption}”</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      ) : (
        <p className="mt-6 text-sm text-muted">Add a title, a date and at least one platform to see the plan.</p>
      )}
    </div>
  )
}

function planText(plan: ReturnType<typeof buildPlan>): string {
  return plan.map((p) => `${p.day} (${offsetLabel(p.offset)}) · ${PLATFORM_NAMES[p.platform]} · ${p.format}\n${p.idea}\n"${p.caption}"`).join('\n\n')
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    // Older browsers: nothing else to do here; the text is on screen to select.
  }
}

function downloadText(name: string, text: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  a.download = name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

// -----------------------------------------------------------------------------
// Documents
// -----------------------------------------------------------------------------
function TemplatePage({ template }: { template: Template }) {
  const [values, setValues] = useState<Record<string, string>>({})
  const [copied, setCopied] = useState(false)
  const text = template.render(values)

  return (
    <div>
      <BackLink href="#/tools">Tools</BackLink>
      <PageHeader title={template.title}>{template.blurb}</PageHeader>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_1fr]">
        <div className="grid content-start gap-3 print:hidden">
          {template.fields.map((f) => (
            <Field key={f.key} label={f.label} hint={f.hint}>
              {f.long ? (
                <textarea className="input min-h-24" value={values[f.key] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
              ) : (
                <input className="input" value={values[f.key] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))} />
              )}
            </Field>
          ))}
        </div>
        <div>
          <div className="mb-3 flex flex-wrap gap-2 print:hidden">
            <Button
              variant="primary"
              onClick={() => {
                void copyText(text).then(() => setCopied(true))
              }}
            >
              <Copy size={16} aria-hidden="true" /> {copied ? 'Copied' : 'Copy'}
            </Button>
            <Button onClick={() => downloadText(templateFileName(template, values), text)}>
              <Download size={16} aria-hidden="true" /> Download
            </Button>
            <Button onClick={() => window.print()}>
              <Printer size={16} aria-hidden="true" /> Print or PDF
            </Button>
          </div>
          <pre className="card whitespace-pre-wrap p-5 font-sans text-sm leading-relaxed print:border-0 print:p-0">{text}</pre>
          {template.kind === 'agreement' ? (
            <p className="mt-3 text-sm text-faint print:hidden">A starting point in plain words, not legal advice. Have a music lawyer read it before anyone signs.</p>
          ) : null}
        </div>
      </div>
    </div>
  )
}

// -----------------------------------------------------------------------------
// Calculators
// -----------------------------------------------------------------------------
function num(s: string): number {
  const n = Number(String(s).replace(/[^0-9.-]/g, ''))
  return Number.isFinite(n) ? n : 0
}

function NumberField({ label, value, onChange, hint }: { label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      <input className="input" inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  )
}

function Result({ items }: { items: { label: string; value: string; big?: boolean }[] }) {
  return (
    <div className="card grid gap-3 p-5 sm:grid-cols-2">
      {items.map((i) => (
        <div key={i.label}>
          <p className="text-sm text-muted">{i.label}</p>
          <p className={i.big ? 'text-2xl font-bold tabular-nums text-accent' : 'text-lg font-semibold tabular-nums'}>{i.value}</p>
        </div>
      ))}
    </div>
  )
}

function CalcPage({ title, blurb, children }: { title: string; blurb: string; children: ReactNode }) {
  return (
    <div>
      <BackLink href="#/tools">Tools</BackLink>
      <PageHeader title={title}>{blurb}</PageHeader>
      {children}
    </div>
  )
}

function StreamsCalc() {
  const [plays, setPlays] = useState<Record<string, string>>({ spotify: '100000' })
  const [rates, setRates] = useState<Record<string, string>>(() => Object.fromEntries(STREAM_RATES.map((r) => [r.id, String(r.perPlay)])))
  const [cut, setCut] = useState('15')
  const [target, setTarget] = useState('1000')
  const lines: StreamLine[] = STREAM_RATES.map((r) => ({ id: r.id, plays: num(plays[r.id] ?? ''), perPlay: num(rates[r.id] ?? '') }))
  const result = streamEarnings(lines, num(cut))
  const need = playsFor(num(target), lines, num(cut))
  return (
    <CalcPage title="Streaming earnings" blurb="The rates are rough averages. Change them to what your own statements show.">
      <div className="card overflow-x-auto p-5">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted">
              <th className="pb-2 font-medium">Platform</th>
              <th className="pb-2 font-medium">Plays</th>
              <th className="pb-2 font-medium">US$ per play</th>
              <th className="pb-2 text-right font-medium">Earns</th>
            </tr>
          </thead>
          <tbody>
            {STREAM_RATES.map((r, i) => (
              <tr key={r.id}>
                <td className="py-1 pr-3">{r.name}</td>
                <td className="py-1 pr-3">
                  <input aria-label={`${r.name} plays`} className="input" inputMode="numeric" value={plays[r.id] ?? ''} onChange={(e) => setPlays((p) => ({ ...p, [r.id]: e.target.value }))} />
                </td>
                <td className="py-1 pr-3">
                  <input aria-label={`${r.name} rate`} className="input" inputMode="decimal" value={rates[r.id] ?? ''} onChange={(e) => setRates((p) => ({ ...p, [r.id]: e.target.value }))} />
                </td>
                <td className="py-1 text-right tabular-nums">{money(result.per[i]?.gross ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <NumberField label="Distributor's cut %" value={cut} onChange={setCut} hint="Use 0 if you pay a yearly fee instead" />
        <NumberField label="Target to earn (US$)" value={target} onChange={setTarget} />
      </div>
      <div className="mt-4">
        <Result
          items={[
            { label: 'You get', value: money(result.net), big: true },
            { label: 'Before the distributor', value: money(result.gross) },
            { label: 'Total plays', value: new Intl.NumberFormat('en-US').format(result.plays) },
            { label: `Plays for ${money(num(target), 0)}`, value: need === null ? '–' : new Intl.NumberFormat('en-US').format(need) },
          ]}
        />
      </div>
    </CalcPage>
  )
}

function SplitCalc() {
  const [amount, setAmount] = useState('1000')
  const [shares, setShares] = useState<{ name: string; percent: string }[]>([
    { name: 'Writer 1', percent: '50' },
    { name: 'Producer', percent: '50' },
  ])
  const parsed: Share[] = shares.map((s) => ({ name: s.name, percent: num(s.percent) }))
  const result = splitAmount(num(amount), parsed)
  return (
    <CalcPage title="Split a payment" blurb="Shares should add up to 100%.">
      <div className="card grid gap-3 p-5">
        <NumberField label="Amount (US$)" value={amount} onChange={setAmount} />
        {shares.map((s, i) => (
          <div key={i} className="grid grid-cols-[1fr_6rem_7rem_auto] items-end gap-2">
            <Field label={i === 0 ? 'Name' : ''}>
              <input className="input" aria-label="Name" value={s.name} onChange={(e) => setShares((all) => all.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
            </Field>
            <Field label={i === 0 ? 'Share %' : ''}>
              <input className="input" aria-label="Share percent" inputMode="decimal" value={s.percent} onChange={(e) => setShares((all) => all.map((x, j) => (j === i ? { ...x, percent: e.target.value } : x)))} />
            </Field>
            <p className="pb-2.5 text-right tabular-nums">{money(result.parts[i] ?? 0)}</p>
            <button type="button" className="pb-2.5 text-sm text-muted hover:text-ink" aria-label={`Remove ${s.name}`} onClick={() => setShares((all) => all.filter((_, j) => j !== i))} disabled={shares.length <= 1}>
              Remove
            </button>
          </div>
        ))}
        <div>
          <Button onClick={() => setShares((all) => [...all, { name: `Person ${all.length + 1}`, percent: '0' }])}>Add a person</Button>
        </div>
        <p className={result.balanced ? 'text-sm text-ok' : 'text-sm text-danger'}>
          Shares add up to {result.totalPercent}%{result.balanced ? '.' : '. Change them to make 100%.'}
        </p>
      </div>
    </CalcPage>
  )
}

function RecoupCalc() {
  const [advance, setAdvance] = useState('5000')
  const [costs, setCosts] = useState('2000')
  const [royalty, setRoyalty] = useState('20')
  const [perPlay, setPerPlay] = useState('0.004')
  const [monthly, setMonthly] = useState('100000')
  const r = recoupment({ advance: num(advance), costs: num(costs), royaltyPercent: num(royalty), incomePerPlay: num(perPlay), monthlyPlays: num(monthly) })
  return (
    <CalcPage title="Advance payback" blurb="Until it pays back, the label keeps your royalty to cover the advance and the costs it recoups.">
      <div className="card grid gap-4 p-5 sm:grid-cols-2">
        <NumberField label="Advance (US$)" value={advance} onChange={setAdvance} />
        <NumberField label="Recoupable costs (US$)" value={costs} onChange={setCosts} hint="Video, recording, marketing the deal says you repay" />
        <NumberField label="Your royalty %" value={royalty} onChange={setRoyalty} />
        <NumberField label="Label income per play (US$)" value={perPlay} onChange={setPerPlay} />
        <NumberField label="Plays per month" value={monthly} onChange={setMonthly} />
      </div>
      <div className="mt-4">
        <Result
          items={[
            { label: 'Months to pay back', value: r.months === null ? '–' : String(r.months), big: true },
            { label: 'To pay back', value: money(r.owed) },
            { label: 'Your share per play', value: money(r.perPlay, 5) },
            { label: 'Plays needed', value: r.plays === null ? '–' : new Intl.NumberFormat('en-US').format(r.plays) },
          ]}
        />
      </div>
    </CalcPage>
  )
}

function ShowCalc() {
  const [v, setV] = useState({ fee: '3000', people: '3', nights: '2', flights: '450', hotel: '120', perDiem: '40', band: '600', other: '100', commission: '10' })
  const set = (k: keyof typeof v) => (value: string) => setV((x) => ({ ...x, [k]: value }))
  const r = showBudget({
    fee: num(v.fee),
    people: num(v.people),
    nights: num(v.nights),
    flights: num(v.flights),
    hotelPerNight: num(v.hotel),
    perDiem: num(v.perDiem),
    band: num(v.band),
    other: num(v.other),
    commissionPercent: num(v.commission),
  })
  return (
    <CalcPage title="Show budget" blurb="Hotel assumes two people to a room.">
      <div className="card grid gap-4 p-5 sm:grid-cols-3">
        <NumberField label="Fee (US$)" value={v.fee} onChange={set('fee')} />
        <NumberField label="People travelling" value={v.people} onChange={set('people')} />
        <NumberField label="Nights" value={v.nights} onChange={set('nights')} />
        <NumberField label="Flight per person" value={v.flights} onChange={set('flights')} />
        <NumberField label="Hotel per room per night" value={v.hotel} onChange={set('hotel')} />
        <NumberField label="Food per person per day" value={v.perDiem} onChange={set('perDiem')} />
        <NumberField label="Band or DJ" value={v.band} onChange={set('band')} />
        <NumberField label="Other costs" value={v.other} onChange={set('other')} />
        <NumberField label="Agent commission %" value={v.commission} onChange={set('commission')} />
      </div>
      <div className="mt-4">
        <Result
          items={[
            { label: 'Left after costs', value: money(r.left), big: true },
            { label: 'Total costs', value: money(r.costs) },
            { label: 'Flights and hotel', value: money(r.travel + r.hotel) },
            { label: 'Commission', value: money(r.commission) },
          ]}
        />
      </div>
    </CalcPage>
  )
}

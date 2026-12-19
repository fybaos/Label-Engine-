// What a client sees when they open their job link. No sign-in: the token in
// the link is the key, and the database only ever hands this page what's
// safe for the client to see (public.client_job).
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Download, Printer } from 'lucide-react'
import { LicenceDocument, PrintLicenceButton } from '../components/LicenceDocument'
import { Button, Dot, ErrorNote, Field } from '../components/ui'
import type { LicenceView } from '../lib/beats'
import { useAction, useLoad } from '../lib/hooks'
import { formatMoney, moneyInput, parseMoney } from '../lib/money'
import { CLAIM_METHOD_LABELS, paypalMeLink, type ClaimMethod } from '../lib/royalties'
import { formatSeconds } from '../lib/preview'
import { formatDay, formatInstantDay, quantityText, type JobStage, type RateUnit, type SessionKind, SESSION_KIND_LABELS } from '../lib/studio'
import { db, value } from '../lib/supabase'
import { deviceTimeZone, formatClock, zoneLabel } from '../lib/time'

interface ClientVersion {
  id: string
  number: number
  title: string
  kind: string
  note: string | null
  preview_path: string | null
  preview_seconds: number | null
  delivered_at: string
  feedback: string | null
  feedback_at: string | null
  feedback_from: 'client' | 'studio' | null
  approved_at: string | null
  has_full: boolean
  full_url: string | null
}

interface ClientView {
  closed: boolean
  studio: { name: string; payment_instructions?: string | null; terms?: string | null }
  job: {
    title: string
    stage: JobStage
    client_name?: string | null
    currency: string
    due_on: string | null
    quote_sent: boolean
    quote_valid_until: string | null
    accepted_at: string | null
    accepted_name: string | null
    deposit_percent: number
    revisions_included: number
    revisions_used: number
    invoice: string | null
    invoiced_on: string | null
    unlocked: boolean
  }
  lines: { description: string; quantity: number; unit: RateUnit; unit_price_cents: number; total_cents: number }[]
  money: {
    subtotal_cents: number
    discount_cents: number
    total_cents: number
    deposit_cents: number
    paid_cents: number
    balance_cents: number
  } | null
  sessions: { starts_at: string; ends_at: string; place: string | null; kind: SessionKind; status: string }[]
  versions: ClientVersion[]
}

function previewSrc(path: string): string {
  return db().storage.from('previews').getPublicUrl(path).data.publicUrl
}

export function ClientLinkPage({ token }: { token: string }) {
  const view = useLoad<ClientView | null>(async () => value<ClientView | null>(await db().rpc('client_job', { p_token: token })), token)

  useEffect(() => {
    const data = view.data
    document.title = data ? `${data.job.title} – ${data.studio.name}` : 'Your job'
  }, [view.data])

  if (view.data === undefined) {
    return (
      <Page>
        {view.error ? <ErrorNote message={view.error} /> : <p className="py-10 text-muted" role="status">Loading…</p>}
      </Page>
    )
  }
  if (view.data === null) {
    return (
      <Page>
        <h1 className="text-[1.75rem]">This link doesn’t work</h1>
        <p className="mt-2 max-w-[56ch] text-muted">
          It may have been replaced with a new one. Ask the studio to send you the current link.
        </p>
      </Page>
    )
  }

  const data = view.data
  if (data.closed) {
    return (
      <Page studio={data.studio.name}>
        <h1 className="text-[1.75rem] leading-tight md:text-[2rem]">{data.job.title}</h1>
        <p className="mt-2 text-muted">This job is closed. Message {data.studio.name} if you have questions.</p>
      </Page>
    )
  }

  return (
    <Page studio={data.studio.name}>
      <header>
        <h1 className="text-[1.75rem] leading-tight md:text-[2.25rem]">{data.job.title}</h1>
        <p className="mt-2 text-muted">
          {data.job.client_name ? `For ${data.job.client_name}. ` : ''}
          {statusLine(data)}
        </p>
      </header>
      <QuoteCard data={data} token={token} reload={view.reload} />
      <PayCard token={token} />
      <Sessions data={data} />
      <Listen data={data} token={token} reload={view.reload} />
      <Licences token={token} />
      <Files data={data} />
    </Page>
  )
}

function Page({ studio, children }: { studio?: string; children: ReactNode }) {
  return (
    <div className="min-h-dvh px-4 pb-16 pt-[max(2rem,env(safe-area-inset-top))] md:px-8 md:pt-14">
      <main className="mx-auto w-full max-w-2xl">
        {studio ? <p className="mb-6 text-[0.9375rem] font-semibold">{studio}</p> : null}
        {children}
        <p className="mt-16 text-sm text-faint print:hidden">Sent with Fyba OS</p>
      </main>
    </div>
  )
}

function statusLine(data: ClientView): string {
  const { job, versions } = data
  const latest = versions[0]
  if (job.stage === 'done') return `All done. Thank you for working with ${data.studio.name}.`
  if (latest?.approved_at) return `You signed off on ${latest.title}.`
  if (latest && latest.feedback && latest.feedback_from === 'client') return 'Your notes are with the studio.'
  if (latest) return `${latest.title} is ready to hear.`
  if (!job.quote_sent) return 'Your quote is being put together.'
  if (!job.accepted_at) return job.quote_valid_until ? `Your quote is ready. It’s valid until ${formatDay(job.quote_valid_until, true)}.` : 'Your quote is ready.'
  return 'Booked. The work is under way.'
}

function Card({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="mt-10">
      <div className="flex items-center gap-3 border-b border-line pb-2">
        <h2 className="text-[1.0625rem]">{title}</h2>
        {aside ? <div className="ml-auto">{aside}</div> : null}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  )
}

function Row({ label, amount, strong = false }: { label: string; amount: string; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-6 ${strong ? 'font-semibold' : ''}`}>
      <dt className={strong ? '' : 'text-muted'}>{label}</dt>
      <dd className="tabular-nums">{amount}</dd>
    </div>
  )
}

function QuoteCard({ data, token, reload }: { data: ClientView; token: string; reload: () => void }) {
  const { job, lines, money, studio } = data
  const action = useAction()
  const [name, setName] = useState('')
  if (!job.quote_sent || !money) return null
  const currency = job.currency
  const canAccept = job.stage === 'quoted' && !job.accepted_at
  const depositOwed = money.deposit_cents > 0 && job.deposit_percent < 100 && money.paid_cents < money.deposit_cents

  async function accept(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return action.setError('Type your name to accept the quote.')
    const accepted = await action.run(async () => {
      value(await db().rpc('client_accept_quote', { p_token: token, p_name: name.trim() }))
    })
    if (accepted) reload()
  }

  return (
    <Card
      title={job.invoice ? `Invoice ${job.invoice}` : 'Quote'}
      aside={
        <button type="button" className="btn btn-ghost print:hidden" onClick={() => window.print()}>
          <Printer size={16} aria-hidden="true" /> Print or save as PDF
        </button>
      }
    >
      {job.invoice && job.invoiced_on ? <p className="mb-3 text-sm text-muted">Issued {formatDay(job.invoiced_on, true)}</p> : null}
      <ul className="rows">
        {lines.map((line, index) => (
          <li key={index} className="flex items-start gap-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{line.description}</p>
              {line.quantity !== 1 ? (
                <p className="text-sm text-muted">
                  {quantityText(line.quantity, line.unit)} at {formatMoney(line.unit_price_cents, currency)}
                </p>
              ) : null}
            </div>
            <p className="tabular-nums">{formatMoney(line.total_cents, currency)}</p>
          </li>
        ))}
      </ul>
      <dl className="mt-4 grid gap-1.5 border-t border-line pt-4 text-[0.9375rem]">
        {money.discount_cents > 0 ? (
          <>
            <Row label="Subtotal" amount={formatMoney(money.subtotal_cents, currency)} />
            <Row label="Discount" amount={`-${formatMoney(money.discount_cents, currency)}`} />
          </>
        ) : null}
        <Row label="Total" amount={formatMoney(money.total_cents, currency)} strong />
        {depositOwed ? (
          <Row label={`Deposit to book (${job.deposit_percent}%)`} amount={formatMoney(money.deposit_cents, currency)} />
        ) : null}
        {money.paid_cents !== 0 ? <Row label="Paid" amount={formatMoney(money.paid_cents, currency)} /> : null}
        {money.paid_cents !== 0 || job.accepted_at ? (
          <Row
            label={money.balance_cents <= 0 ? 'Paid in full' : 'Balance due'}
            amount={formatMoney(Math.max(money.balance_cents, 0), currency)}
            strong
          />
        ) : null}
      </dl>

      {job.revisions_included > 0 ? (
        <p className="mt-4 text-sm text-muted">
          Includes {job.revisions_included} revision round{job.revisions_included === 1 ? '' : 's'}.
          {job.due_on ? ` Due ${formatDay(job.due_on, true)}.` : ''}
        </p>
      ) : null}

      {job.accepted_at ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-ok">
          <Dot tone="green" />
          Accepted{job.accepted_name ? ` by ${job.accepted_name}` : ''} on {formatInstantDay(job.accepted_at, deviceTimeZone(), true)}.
        </p>
      ) : null}

      {canAccept ? (
        <form onSubmit={accept} className="mt-6 grid gap-3 rounded-xl bg-sunken p-4 print:hidden">
          <p className="font-medium">Happy with it? Accept the quote to book.</p>
          <Field label="Your name">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="name" />
          </Field>
          <ErrorNote message={action.error} />
          <div>
            <Button type="submit" variant="primary" busy={action.busy}>
              Accept quote
            </Button>
          </div>
        </form>
      ) : null}

      {studio.payment_instructions && (job.accepted_at || job.invoice) && money.balance_cents > 0 ? (
        <div className="mt-6">
          <p className="field-label">How to pay</p>
          <p className="mt-1 whitespace-pre-line">{studio.payment_instructions}</p>
        </div>
      ) : null}
      {studio.terms ? (
        <details className="mt-6">
          <summary className="cursor-pointer text-sm font-medium text-muted">Terms</summary>
          <p className="mt-2 whitespace-pre-line text-sm">{studio.terms}</p>
        </details>
      ) : null}
    </Card>
  )
}

function Sessions({ data }: { data: ClientView }) {
  const timeZone = deviceTimeZone()
  const now = new Date()
  const sessions = data.sessions.filter((s) => s.status === 'booked' && new Date(s.ends_at) > now)
  if (!sessions.length) return null
  return (
    <Card title="Sessions">
      <ul className="rows">
        {sessions.map((s) => {
          const start = new Date(s.starts_at)
          const day = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'long', day: 'numeric', month: 'long' }).format(start)
          return (
            <li key={s.starts_at} className="py-3">
              <p className="font-medium">{day}</p>
              <p className="text-sm text-muted">
                {SESSION_KIND_LABELS[s.kind]}, {formatClock(start, timeZone)} to {formatClock(new Date(s.ends_at), timeZone)}
                {s.place ? `, ${s.place}` : ''}
              </p>
            </li>
          )
        })}
      </ul>
      <p className="mt-2 text-sm text-faint">Times are {zoneLabel(timeZone)}.</p>
    </Card>
  )
}

function Listen({ data, token, reload }: { data: ClientView; token: string; reload: () => void }) {
  const { versions, job } = data
  if (!versions.length) return null
  const [latest, ...earlier] = versions
  if (!latest) return null
  const open = job.stage !== 'done' && job.stage !== 'lost'
  return (
    <Card title="Listen">
      <p className="mb-4 text-sm text-muted">
        Previews carry a soft audio watermark. {job.revisions_included > 0
          ? `You’ve used ${Math.min(job.revisions_used, 99)} of ${job.revisions_included} revision round${job.revisions_included === 1 ? '' : 's'} included.`
          : ''}
      </p>
      <VersionBlock version={latest} token={token} reload={reload} canRespond={open && !latest.approved_at} />
      {earlier.length ? (
        <details className="mt-6">
          <summary className="cursor-pointer text-sm font-medium text-muted">Earlier versions ({earlier.length})</summary>
          <div className="mt-2 grid gap-6">
            {earlier.map((v) => (
              <VersionBlock key={v.id} version={v} token={token} reload={reload} canRespond={false} />
            ))}
          </div>
        </details>
      ) : null}
    </Card>
  )
}

function VersionBlock({ version, token, reload, canRespond }: { version: ClientVersion; token: string; reload: () => void; canRespond: boolean }) {
  const action = useAction()
  const [mode, setMode] = useState<'idle' | 'notes' | 'approve'>('idle')
  const [notes, setNotes] = useState(version.feedback_from === 'client' ? (version.feedback ?? '') : '')

  async function sendNotes(event: FormEvent) {
    event.preventDefault()
    if (!notes.trim()) return action.setError('Write what you’d like changed.')
    const sent = await action.run(async () => {
      value(await db().rpc('client_send_feedback', { p_token: token, p_version: version.id, p_feedback: notes.trim() }))
    })
    if (sent) {
      setMode('idle')
      reload()
    }
  }

  async function approve() {
    const done = await action.run(async () => {
      value(await db().rpc('client_approve_version', { p_token: token, p_version: version.id }))
    })
    if (done) reload()
  }

  return (
    <div className="pt-2">
      <p className="font-medium">
        {version.title}
        <span className="ml-2 text-sm font-normal text-muted">
          {formatInstantDay(version.delivered_at, deviceTimeZone())}
          {version.preview_seconds ? `, ${formatSeconds(version.preview_seconds)}` : ''}
        </span>
      </p>
      {version.note ? <p className="mt-1 whitespace-pre-line text-[0.9375rem]">{version.note}</p> : null}
      {version.preview_path ? (
        <audio className="mt-3 w-full print:hidden" controls preload="metadata" src={previewSrc(version.preview_path)}>
          <a href={previewSrc(version.preview_path)}>Play the preview</a>
        </audio>
      ) : null}
      {version.feedback ? (
        <div className="mt-3 rounded-lg bg-sunken px-3 py-2">
          <p className="text-sm font-medium">{version.feedback_from === 'client' ? 'Your notes' : 'Changes noted by the studio'}</p>
          <p className="mt-1 whitespace-pre-line text-[0.9375rem]">{version.feedback}</p>
        </div>
      ) : null}
      {version.approved_at ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-ok">
          <Dot tone="green" /> Signed off {formatInstantDay(version.approved_at, deviceTimeZone(), true)}
        </p>
      ) : null}

      {canRespond && mode === 'idle' ? (
        <div className="mt-4 flex flex-wrap gap-2 print:hidden">
          <Button variant="quiet" onClick={() => setMode('notes')}>
            {version.feedback_from === 'client' ? 'Edit my notes' : 'Ask for changes'}
          </Button>
          <Button variant="primary" onClick={() => setMode('approve')}>
            Sign off on this version
          </Button>
        </div>
      ) : null}
      {canRespond && mode === 'notes' ? (
        <form onSubmit={sendNotes} className="mt-4 grid gap-3 print:hidden">
          <Field label="What would you like changed?" hint="Time stamps help, like “1:32 vocals up a touch”.">
            <textarea className="input min-h-28" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={4000} />
          </Field>
          <ErrorNote message={action.error} />
          <div className="flex gap-2">
            <Button type="submit" variant="primary" busy={action.busy}>
              Send notes
            </Button>
            <Button variant="ghost" onClick={() => setMode('idle')}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      {canRespond && mode === 'approve' ? (
        <div className="mt-4 rounded-xl bg-sunken p-4 print:hidden">
          <p className="font-medium">Sign off on {version.title}?</p>
          <p className="mt-1 text-sm text-muted">This tells the studio it’s final. The full-quality files unlock once the balance is paid.</p>
          <ErrorNote message={action.error} />
          <div className="mt-3 flex gap-2">
            <Button variant="primary" busy={action.busy} onClick={() => void approve()}>
              Yes, sign off
            </Button>
            <Button variant="ghost" onClick={() => setMode('idle')}>
              Not yet
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function Files({ data }: { data: ClientView }) {
  const withFiles = data.versions.filter((v) => v.has_full)
  if (!withFiles.length) return null
  const { job, money } = data
  return (
    <Card title="Full-quality files">
      {job.unlocked ? (
        <ul className="grid gap-2">
          {withFiles.map((v) =>
            v.full_url ? (
              <li key={v.id}>
                <a className="btn btn-quiet" href={v.full_url} target="_blank" rel="noreferrer">
                  <Download size={16} aria-hidden="true" /> {v.title}
                </a>
              </li>
            ) : null,
          )}
        </ul>
      ) : (
        <p className="text-muted">
          They unlock as soon as the balance is paid
          {money && money.balance_cents > 0 ? ` (${formatMoney(money.balance_cents, job.currency)} to go)` : ''}.
        </p>
      )}
    </Card>
  )
}

/** Beat licences on this job: read, sign, print. */
function Licences({ token }: { token: string }) {
  const list = useLoad<LicenceView[]>(async () => value<LicenceView[]>(await db().rpc('client_licences', { p_token: token })) ?? [], token)
  const licences = list.data ?? []
  if (!licences.length) return null
  return (
    <Card title={licences.length === 1 ? 'Your licence' : 'Your licences'}>
      <div className="grid gap-10">
        {licences.map((licence) => (
          <LicenceBlock key={licence.id} licence={licence} token={token} reload={list.reload} />
        ))}
      </div>
    </Card>
  )
}

function LicenceBlock({ licence, token, reload }: { licence: LicenceView; token: string; reload: () => void }) {
  const action = useAction()
  const [name, setName] = useState('')
  const [agreed, setAgreed] = useState(false)

  async function sign(event: FormEvent) {
    event.preventDefault()
    if (!agreed) return action.setError('Tick the box to say you agree to the licence.')
    if (!name.trim()) return action.setError('Type your full name to sign.')
    const signed = await action.run(async () => {
      value(await db().rpc('client_sign_licence', { p_token: token, p_licence: licence.id, p_name: name.trim() }))
    })
    if (signed) reload()
  }

  return (
    <div>
      {licence.beat_preview_path ? (
        <audio className="mb-4 w-full print:hidden" controls preload="none" src={previewSrc(licence.beat_preview_path)}>
          <a href={previewSrc(licence.beat_preview_path)}>Play the beat</a>
        </audio>
      ) : null}
      <LicenceDocument view={licence} />
      {licence.status === 'issued' ? (
        <form onSubmit={sign} className="mt-6 grid gap-3 rounded-xl bg-sunken p-4 print:hidden">
          <p className="font-medium">Sign the licence</p>
          <label className="flex items-start gap-2 text-[0.9375rem]">
            <input type="checkbox" className="mt-1" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            I’ve read this licence and agree to it, as {licence.licensee_name}.
          </label>
          <Field label="Your full name" hint="Typing your name here is your signature.">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="name" />
          </Field>
          <ErrorNote message={action.error} />
          <div>
            <Button type="submit" variant="primary" busy={action.busy}>
              Sign licence
            </Button>
          </div>
        </form>
      ) : null}
      <div className="mt-3">
        <PrintLicenceButton id={licence.id} />
      </div>
    </div>
  )
}

interface PayOptions {
  currency: string
  due_cents: number
  is_deposit: boolean
  balance_cents: number
  reference: string
  paypal_me: string | null
  pay_link: string | null
  pay_link_label: string | null
  pending: { amount_cents: number; method: ClaimMethod; created_at: string }[]
}

const CLAIM_METHODS: ClaimMethod[] = ['paypal', 'wipay', 'card', 'bank_transfer', 'lynk', 'other']

/** What's due now and how to pay it. Saying "I've paid" only tells the studio; it counts once they confirm it. */
function PayCard({ token }: { token: string }) {
  const options = useLoad<PayOptions | null>(async () => value<PayOptions | null>(await db().rpc('client_payment_options', { p_token: token })), `pay:${token}`)
  const action = useAction()
  const [telling, setTelling] = useState(false)
  const [sent, setSent] = useState(false)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<ClaimMethod>('paypal')
  const [reference, setReference] = useState('')
  const [name, setName] = useState('')

  const data = options.data
  if (!data || (data.due_cents <= 0 && data.pending.length === 0)) return null
  const paypal = paypalMeLink(data.paypal_me, data.due_cents, data.currency)

  async function report(event: FormEvent) {
    event.preventDefault()
    const cents = parseMoney(amount)
    if (!cents) return action.setError('Enter the amount you paid.')
    if (!name.trim()) return action.setError('Type the name the payment was made under.')
    const done = await action.run(async () => {
      const result = await db().rpc('client_report_payment', {
        p_token: token,
        p_amount_cents: cents,
        p_method: method,
        p_reference: reference.trim() || null,
        p_name: name.trim(),
      })
      if (result.error) throw result.error
    })
    if (done) {
      setTelling(false)
      setSent(true)
      options.reload()
    }
  }

  return (
    <Card title={data.is_deposit ? 'Pay the deposit' : 'Pay the balance'}>
      {data.due_cents > 0 ? (
        <>
          <p className="text-[1.375rem] font-semibold tabular-nums">{formatMoney(data.due_cents, data.currency)}</p>
          <p className="text-sm text-muted">Put “{data.reference}” as the reference so the studio can match it.</p>
          <div className="mt-4 flex flex-wrap gap-2 print:hidden">
            {paypal ? (
              <a className="btn btn-primary" href={paypal} target="_blank" rel="noreferrer noopener">
                Pay with PayPal
              </a>
            ) : null}
            {data.pay_link ? (
              <a className={`btn ${paypal ? 'btn-quiet' : 'btn-primary'}`} href={data.pay_link} target="_blank" rel="noreferrer noopener">
                {data.pay_link_label?.trim() || 'Pay online'}
              </a>
            ) : null}
            {!telling ? (
              <Button variant="ghost" onClick={() => (setTelling(true), setSent(false), setAmount(moneyInput(data.due_cents)))}>
                I’ve paid
              </Button>
            ) : null}
          </div>
          {!paypal && !data.pay_link ? (
            <p className="mt-2 text-sm text-muted">Pay the way the studio’s instructions above say, then let them know here.</p>
          ) : null}
        </>
      ) : null}

      {telling ? (
        <form onSubmit={report} className="mt-4 grid gap-3 rounded-xl bg-sunken p-4 print:hidden">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={`Amount you paid (${data.currency})`}>
              <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <Field label="How you paid">
              <select className="input" value={method} onChange={(e) => setMethod(e.target.value as ClaimMethod)}>
                {CLAIM_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {CLAIM_METHOD_LABELS[m]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Name the payment was made under">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="name" />
          </Field>
          <Field label="Transaction or receipt number" hint="Optional, but it helps the studio find it.">
            <input className="input" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} />
          </Field>
          <ErrorNote message={action.error} />
          <div className="flex gap-2">
            <Button type="submit" variant="primary" busy={action.busy}>
              Let the studio know
            </Button>
            <Button variant="ghost" onClick={() => setTelling(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {sent ? <p className="mt-3 text-sm text-ok" role="status">Thanks. The studio will confirm it once it arrives.</p> : null}
      {data.pending.length ? (
        <ul className="mt-4 grid gap-1 text-sm text-muted">
          {data.pending.map((p, i) => (
            <li key={`${p.created_at}-${i}`} className="flex items-center gap-2">
              <Dot tone="none" />
              {formatMoney(p.amount_cents, data.currency)} by {CLAIM_METHOD_LABELS[p.method]}, waiting for the studio to confirm
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  )
}

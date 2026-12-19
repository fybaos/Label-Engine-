import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Copy, ExternalLink, Mail, MessageCircle } from 'lucide-react'
import { LicenceDocument, PrintLicenceButton } from '../components/LicenceDocument'
import { BackLink, Button, Dot, Empty, ErrorNote, Field, Loading, Note, SectionTitle } from '../components/ui'
import {
  beatAvailability,
  DEFAULT_TERMS,
  KIND_LABELS,
  licenceLabel,
  licenceView,
  parseLimit,
  STATUS_LABELS,
  type Licence,
  type LicenceKind,
  type LicenceView,
} from '../lib/beats'
import { useAction, useNow, type Loaded } from '../lib/hooks'
import { CURRENCIES, formatMoney, moneyInput, parseMoney } from '../lib/money'
import { formatSeconds, loadTag, makePreview, type PreviewStage } from '../lib/preview'
import {
  bundleJobs,
  clientLink,
  formatDay,
  formatInstantDay,
  formatWhen,
  instagramLink,
  invoiceLabel,
  lineTotal,
  METHOD_LABELS,
  nextStep,
  PAYMENT_KIND_LABELS,
  quantityText,
  quoteMessage,
  SERVICE_LABELS,
  SESSION_KIND_LABELS,
  SESSION_STATUS_LABELS,
  sessionWhen,
  SOURCE_LABELS,
  SOURCE_PHRASES,
  STAGE_LABELS,
  STAGE_ORDER,
  UNIT_LABELS,
  VERSION_KIND_LABELS,
  whatsappLink,
  type JobBundle,
  type JobLine,
  type JobSession,
  type JobSource,
  type JobStage,
  type JobVersion,
  type PaymentKind,
  type PaymentMethod,
  type RateUnit,
  type SessionKind,
  type SessionStatus,
  type StudioData,
  type StudioService,
  type VersionKind,
} from '../lib/studio'
import { canRunStudio } from '../lib/roles'
import { CLAIM_METHOD_LABELS, type PaymentClaim } from '../lib/royalties'
import { db, ok, value } from '../lib/supabase'
import { addDays, dayKey, deviceTimeZone, zonedTimeToUtc, zoneLabel } from '../lib/time'
import { useWorkspace } from '../workspace'

interface SectionProps {
  bundle: JobBundle
  data: StudioData
  runs: boolean
  reload: () => void
}

export function JobPage({ jobId, studio }: { jobId: string; studio: Loaded<StudioData> }) {
  const { me } = useWorkspace()
  const data = studio.data
  const bundle = useMemo(() => (data ? bundleJobs(data).find((b) => b.job.id === jobId) : undefined), [data, jobId])
  if (!data || !bundle) {
    if (studio.loading) return <Loading label="Opening the job" />
    return (
      <div>
        <BackLink href="#/studio">Studio</BackLink>
        <Empty title="This job isn’t here">It may have been deleted, or it belongs to another label.</Empty>
      </div>
    )
  }
  const props: SectionProps = { bundle, data, runs: canRunStudio(me.role), reload: studio.reload }
  return (
    <div>
      <BackLink href="#/studio">Studio</BackLink>
      <JobHeader {...props} />
      <QuoteSection {...props} />
      <SessionsSection {...props} />
      <LicencesSection {...props} />
      <DeliveriesSection {...props} />
      <MoneySection {...props} />
      <ClientLinkSection {...props} />
      <DetailsSection {...props} />
    </div>
  )
}

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="mt-10">
      <SectionTitle title={title} action={aside} />
      <div className="mt-2">{children}</div>
    </section>
  )
}

function useCopy(): [string | null, (text: string, label: string) => void] {
  const [copied, setCopied] = useState<string | null>(null)
  const copy = (text: string, label: string) => {
    const done = () => {
      setCopied(label)
      window.setTimeout(() => setCopied((current) => (current === label ? null : current)), 2500)
    }
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(done, () => window.prompt('Copy this:', text))
    } else {
      window.prompt('Copy this:', text)
    }
  }
  return [copied, copy]
}

// -----------------------------------------------------------------------------
// Header: who, what, where it stands
// -----------------------------------------------------------------------------
function JobHeader({ bundle, runs, reload }: SectionProps) {
  const { artistById } = useWorkspace()
  const now = useNow()
  const timeZone = useMemo(deviceTimeZone, [])
  const { job, client } = bundle
  const step = nextStep(bundle, now, timeZone)
  const action = useAction()
  const [losing, setLosing] = useState(false)
  const [reason, setReason] = useState('')
  const wa = whatsappLink(client?.phone)
  const ig = instagramLink(client?.instagram)
  const artist = job.artist_id ? artistById.get(job.artist_id) : undefined

  async function moveTo(stage: JobStage, lostReason?: string) {
    const moved = await action.run(async () => {
      ok(
        await db()
          .from('jobs')
          .update(stage === 'lost' ? { stage, lost_reason: lostReason?.trim() || null } : { stage })
          .eq('id', job.id),
      )
    })
    if (moved) {
      setLosing(false)
      reload()
    }
  }

  return (
    <header className="mb-2">
      <h1 className="text-[1.75rem] leading-tight md:text-[2rem]">{job.title}</h1>
      <p className="mt-1 text-muted">
        {client?.name ?? 'Client'}
        {artist ? `, for ${artist.name}` : ''}. Came in {SOURCE_PHRASES[job.source]}.
      </p>
      {client && (wa || client.email || ig) ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {wa ? (
            <a className="btn btn-quiet" href={wa} target="_blank" rel="noreferrer">
              <MessageCircle size={16} aria-hidden="true" /> WhatsApp
            </a>
          ) : null}
          {client.email ? (
            <a className="btn btn-quiet" href={`mailto:${client.email}`}>
              <Mail size={16} aria-hidden="true" /> Email
            </a>
          ) : null}
          {ig ? (
            <a className="btn btn-quiet" href={ig} target="_blank" rel="noreferrer">
              Instagram
            </a>
          ) : null}
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center gap-3 rounded-xl bg-sunken px-4 py-3">
        <Dot tone={step.tone} />
        <p className="min-w-0 flex-1 font-medium">{step.text}</p>
        {runs ? (
          <select
            className="input input-sm w-auto"
            aria-label="Stage"
            value={job.stage}
            disabled={action.busy}
            onChange={(e) => {
              const next = e.target.value as JobStage
              if (next === 'lost') setLosing(true)
              else void moveTo(next)
            }}
          >
            {STAGE_ORDER.map((s) => (
              <option key={s} value={s}>
                {STAGE_LABELS[s]}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-sm text-muted">{STAGE_LABELS[job.stage]}</span>
        )}
      </div>
      {losing ? (
        <form
          className="mt-3 grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            void moveTo('lost', reason)
          }}
        >
          <Field label="Why didn’t it go ahead? (optional)">
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="Went with another engineer, budget …" />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" variant="primary" busy={action.busy}>
              Mark as didn’t go ahead
            </Button>
            <Button variant="ghost" onClick={() => setLosing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      <ErrorNote message={action.error} />
    </header>
  )
}

// -----------------------------------------------------------------------------
// Quote
// -----------------------------------------------------------------------------
function QuoteSection({ bundle, data, runs, reload }: SectionProps) {
  const { org } = useWorkspace()
  const { job, lines, money, client } = bundle
  const action = useAction()
  const [copied, copy] = useCopy()
  const [custom, setCustom] = useState(false)
  const [adding, setAdding] = useState(false)
  const [confirmFloor, setConfirmFloor] = useState(false)
  const quoting = job.stage === 'inquiry' || job.stage === 'quoted'
  const showRates = quoting || adding
  const rates = data.rates.filter((r) => r.active && r.currency === job.currency)
  const below = money.total < money.floor
  const studioName = data.settings?.business_name?.trim() || org.name
  const link = clientLink(job.client_token)
  const message = quoteMessage({
    clientName: client?.name ?? '',
    studioName,
    title: job.title,
    currency: job.currency,
    lines,
    money,
    depositPercent: job.deposit_percent,
    revisionsIncluded: job.revisions_included,
    validUntil: job.quote_valid_until ?? addDays(dayKey(new Date(), deviceTimeZone()), data.settings?.quote_valid_days ?? 14),
    link,
  })
  const wa = whatsappLink(client?.phone, message)

  async function addRate(rateId: string) {
    const rate = data.rates.find((r) => r.id === rateId)
    if (!rate) return
    const added = await action.run(async () => {
      ok(
        await db()
          .from('job_lines')
          .insert({
            org_id: org.id,
            job_id: job.id,
            position: (lines.at(-1)?.position ?? 0) + 1,
            service: rate.service,
            description: rate.name,
            quantity: 1,
            unit: rate.unit,
            unit_price_cents: rate.price_cents,
            floor_cents: rate.floor_cents,
            rate_id: rate.id,
          }),
      )
    })
    if (added) reload()
  }

  async function send(belowOk: boolean) {
    const sent = await action.run(async () => {
      value(await db().rpc('send_quote', { p_job: job.id, p_below_floor_ok: belowOk }))
    })
    if (sent) {
      setConfirmFloor(false)
      reload()
    }
  }

  return (
    <Section title="Quote">
      {lines.length === 0 ? (
        <p className="text-muted">{runs ? 'Nothing priced yet. Add lines from your rate card below.' : 'Nothing priced yet.'}</p>
      ) : (
        <ul className="rows">
          {lines.map((line) => (
            <LineRow key={line.id} line={line} currency={job.currency} runs={runs} reload={reload} />
          ))}
        </ul>
      )}

      {runs && !showRates ? (
        <div className="mt-3">
          <Button variant="ghost" onClick={() => setAdding(true)}>
            Add a line
          </Button>
        </div>
      ) : null}
      {runs && showRates ? (
        <div className="mt-4 grid gap-3">
          {rates.length ? (
            <div className="flex flex-wrap gap-2">
              {rates.map((rate) => (
                <button key={rate.id} type="button" className="chip" disabled={action.busy} onClick={() => void addRate(rate.id)}>
                  + {rate.name} {formatMoney(rate.price_cents, rate.currency)}
                </button>
              ))}
              <button type="button" className="chip" onClick={() => setCustom(true)}>
                + Something else
              </button>
            </div>
          ) : (
            <p className="text-sm text-muted">
              No {job.currency} rates on your{' '}
              <a className="font-medium text-ink underline underline-offset-2" href="#/studio/rates">
                rate card
              </a>{' '}
              yet.{' '}
              <button type="button" className="font-medium text-ink underline underline-offset-2" onClick={() => setCustom(true)}>
                Add a line by hand
              </button>
            </p>
          )}
          {custom ? <CustomLineForm bundle={bundle} onDone={(saved) => (setCustom(false), saved && reload())} /> : null}
        </div>
      ) : null}

      {lines.length ? (
        <dl className="mt-6 grid max-w-sm gap-1.5 text-[0.9375rem]">
          {money.discount > 0 ? (
            <>
              <Amount label="Subtotal" value={formatMoney(money.subtotal, job.currency)} />
              <Amount label="Discount" value={`-${formatMoney(money.discount, job.currency)}`} />
            </>
          ) : null}
          <Amount label="Total" value={formatMoney(money.total, job.currency)} strong />
          {money.deposit > 0 && job.deposit_percent < 100 ? (
            <Amount label={`Deposit to book (${job.deposit_percent}%)`} value={formatMoney(money.deposit, job.currency)} />
          ) : null}
          {runs && money.floor > 0 ? (
            <p className={`text-sm ${below ? 'text-danger' : 'text-muted'}`}>
              {below
                ? `${formatMoney(money.floor - money.total, job.currency)} under your floor of ${formatMoney(money.floor, job.currency)}.`
                : `${formatMoney(money.total - money.floor, job.currency)} above your floor.`}
            </p>
          ) : null}
        </dl>
      ) : null}

      {runs ? <QuoteTerms bundle={bundle} reload={reload} /> : null}

      {job.accepted_at ? (
        <p className="mt-4 flex items-center gap-2 text-sm text-ok">
          <Dot tone="green" />
          Accepted{job.accepted_name ? ` by ${job.accepted_name}` : ''} on {formatInstantDay(job.accepted_at, deviceTimeZone(), true)}.
        </p>
      ) : job.quote_sent_at ? (
        <p className="mt-4 text-sm text-muted">
          Sent {formatInstantDay(job.quote_sent_at, deviceTimeZone())}
          {job.quote_valid_until ? `, valid until ${formatDay(job.quote_valid_until, true)}` : ''}.
        </p>
      ) : null}

      {runs && lines.length ? (
        <div className="mt-4 grid gap-3">
          <div className="flex flex-wrap gap-2">
            <Button variant="quiet" onClick={() => copy(message, 'message')}>
              <Copy size={16} aria-hidden="true" /> {copied === 'message' ? 'Copied' : 'Copy quote message'}
            </Button>
            {wa ? (
              <a className="btn btn-quiet" href={wa} target="_blank" rel="noreferrer">
                <MessageCircle size={16} aria-hidden="true" /> Send on WhatsApp
              </a>
            ) : null}
            {job.stage === 'inquiry' || job.stage === 'quoted' ? (
              <Button
                variant={job.quote_sent_at ? 'quiet' : 'primary'}
                busy={action.busy}
                onClick={() => (below ? setConfirmFloor(true) : void send(false))}
              >
                {job.quote_sent_at ? 'Mark as sent again' : 'Mark quote as sent'}
              </Button>
            ) : null}
          </div>
          {confirmFloor ? (
            <div className="rounded-xl border border-line p-4">
              <p className="font-medium">
                This quote is {formatMoney(money.floor - money.total, job.currency)} under your floor.
              </p>
              <p className="mt-1 text-sm text-muted">Send it anyway? Fine for a favour or a deal you chose on purpose.</p>
              <div className="mt-3 flex gap-2">
                <Button variant="danger" busy={action.busy} onClick={() => void send(true)}>
                  Send under my floor
                </Button>
                <Button variant="ghost" onClick={() => setConfirmFloor(false)}>
                  Change the price
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      <ErrorNote message={action.error} />
    </Section>
  )
}

function Amount({ label, value: amount, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-6">
      <dt className={strong ? 'font-semibold' : 'text-muted'}>{label}</dt>
      <dd className={`tabular-nums ${strong ? 'font-semibold' : ''}`}>{amount}</dd>
    </div>
  )
}

function LineRow({ line, currency, runs, reload }: { line: JobLine; currency: string; runs: boolean; reload: () => void }) {
  const action = useAction()
  const [editing, setEditing] = useState(false)
  const [description, setDescription] = useState(line.description)
  const [quantity, setQuantity] = useState(String(line.quantity))
  const [price, setPrice] = useState(moneyInput(line.unit_price_cents))
  const under = line.floor_cents !== null && line.unit_price_cents < line.floor_cents

  async function save(event: FormEvent) {
    event.preventDefault()
    const qty = Number(quantity)
    const cents = parseMoney(price)
    if (!Number.isFinite(qty) || qty <= 0 || qty > 1000) return action.setError('Quantity is a number above 0.')
    if (cents === null) return action.setError('Enter the price as a number.')
    const saved = await action.run(async () => {
      ok(
        await db()
          .from('job_lines')
          .update({ description: description.trim() || line.description, quantity: Math.round(qty * 100) / 100, unit_price_cents: cents })
          .eq('id', line.id),
      )
    })
    if (saved) {
      setEditing(false)
      reload()
    }
  }

  async function remove() {
    const removed = await action.run(async () => ok(await db().from('job_lines').delete().eq('id', line.id)))
    if (removed) reload()
  }

  if (editing) {
    return (
      <li className="py-3">
        <form onSubmit={save} className="grid gap-3">
          <Field label="Line">
            <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={`How many (${UNIT_LABELS[line.unit].many})`}>
              <input className="input" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            </Field>
            <Field label={`Price per ${UNIT_LABELS[line.unit].one}`}>
              <input className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
            </Field>
          </div>
          <ErrorNote message={action.error} />
          <div className="flex gap-2">
            <Button type="submit" variant="primary" busy={action.busy}>
              Save line
            </Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button variant="ghost" className="ml-auto" busy={action.busy} onClick={() => void remove()}>
              Remove line
            </Button>
          </div>
        </form>
      </li>
    )
  }

  return (
    <li className="flex items-start gap-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{line.description}</p>
        <p className="text-sm text-muted">
          {quantityText(line.quantity, line.unit)} at {formatMoney(line.unit_price_cents, currency)}
          {runs && under && line.floor_cents !== null ? (
            <span className="text-danger">. Under your {formatMoney(line.floor_cents, currency)} floor</span>
          ) : null}
        </p>
      </div>
      <p className="font-medium tabular-nums">{formatMoney(lineTotal(line), currency)}</p>
      {runs ? (
        <Button variant="ghost" onClick={() => setEditing(true)}>
          Edit
        </Button>
      ) : null}
    </li>
  )
}

const SERVICES: StudioService[] = ['production', 'beat_lease', 'beat_exclusive', 'writing', 'recording', 'mixing', 'mastering', 'feature', 'other']
const UNITS: RateUnit[] = ['song', 'hour', 'session', 'verse', 'beat', 'job']

function CustomLineForm({ bundle, onDone }: { bundle: JobBundle; onDone: (saved: boolean) => void }) {
  const { org } = useWorkspace()
  const action = useAction()
  const [service, setService] = useState<StudioService>('other')
  const [description, setDescription] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [unit, setUnit] = useState<RateUnit>('job')
  const [price, setPrice] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    const qty = Number(quantity)
    const cents = parseMoney(price)
    if (!description.trim()) return action.setError('Say what the line is for.')
    if (!Number.isFinite(qty) || qty <= 0 || qty > 1000) return action.setError('Quantity is a number above 0.')
    if (cents === null) return action.setError('Enter the price as a number.')
    const saved = await action.run(async () => {
      ok(
        await db()
          .from('job_lines')
          .insert({
            org_id: org.id,
            job_id: bundle.job.id,
            position: (bundle.lines.at(-1)?.position ?? 0) + 1,
            service,
            description: description.trim(),
            quantity: Math.round(qty * 100) / 100,
            unit,
            unit_price_cents: cents,
          }),
      )
    })
    if (saved) onDone(true)
  }

  return (
    <form onSubmit={submit} className="grid gap-3 rounded-xl border border-line p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Line">
          <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} placeholder="Extra revision round" />
        </Field>
        <Field label="Service">
          <select className="input" value={service} onChange={(e) => setService(e.target.value as StudioService)}>
            {SERVICES.map((s) => (
              <option key={s} value={s}>
                {SERVICE_LABELS[s]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="How many">
          <input className="input" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </Field>
        <Field label="Per">
          <select className="input" value={unit} onChange={(e) => setUnit(e.target.value as RateUnit)}>
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {UNIT_LABELS[u].one}
              </option>
            ))}
          </select>
        </Field>
        <Field label={`Price (${bundle.job.currency})`}>
          <input className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
      </div>
      <ErrorNote message={action.error} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" busy={action.busy}>
          Add line
        </Button>
        <Button variant="ghost" onClick={() => onDone(false)}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function QuoteTerms({ bundle, reload }: { bundle: JobBundle; reload: () => void }) {
  const { job, lines } = bundle
  const action = useAction()
  const [open, setOpen] = useState(false)
  const [discount, setDiscount] = useState(moneyInput(job.discount_cents))
  const [deposit, setDeposit] = useState(String(job.deposit_percent))
  const [revisions, setRevisions] = useState(String(job.revisions_included))
  const [validUntil, setValidUntil] = useState(job.quote_valid_until ?? '')
  const [currency, setCurrency] = useState(job.currency)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const discountCents = discount.trim() ? parseMoney(discount) : 0
    const depositPercent = Number(deposit)
    const revisionRounds = Number(revisions)
    if (discountCents === null) return action.setError('Enter the discount as a number, or leave it empty.')
    if (!Number.isInteger(depositPercent) || depositPercent < 0 || depositPercent > 100)
      return action.setError('The deposit is a percentage from 0 to 100.')
    if (!Number.isInteger(revisionRounds) || revisionRounds < 0 || revisionRounds > 20)
      return action.setError('Revision rounds go from 0 to 20.')
    const saved = await action.run(async () => {
      ok(
        await db()
          .from('jobs')
          .update({
            discount_cents: discountCents,
            deposit_percent: depositPercent,
            revisions_included: revisionRounds,
            quote_valid_until: validUntil || null,
            currency,
          })
          .eq('id', job.id),
      )
    })
    if (saved) {
      setOpen(false)
      reload()
    }
  }

  if (!open) {
    return (
      <p className="mt-4 text-sm text-muted">
        {job.revisions_included} revision round{job.revisions_included === 1 ? '' : 's'} included. Prices in {job.currency}.{' '}
        <button type="button" className="font-medium text-ink underline underline-offset-2" onClick={() => setOpen(true)}>
          Change discount, deposit and terms
        </button>
      </p>
    )
  }

  return (
    <form onSubmit={submit} className="mt-4 grid gap-4 rounded-xl border border-line p-4">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Field label={`Discount (${job.currency})`}>
          <input className="input" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} />
        </Field>
        <Field label="Deposit (%)">
          <input className="input" inputMode="numeric" value={deposit} onChange={(e) => setDeposit(e.target.value)} />
        </Field>
        <Field label="Revision rounds">
          <input className="input" inputMode="numeric" value={revisions} onChange={(e) => setRevisions(e.target.value)} />
        </Field>
        <Field label="Valid until">
          <input className="input" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
        </Field>
        <Field label="Currency" hint={lines.length && currency !== job.currency ? 'Line prices don’t convert. Check them after.' : undefined}>
          <select className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {[...new Set([job.currency, ...CURRENCIES])].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <ErrorNote message={action.error} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" busy={action.busy}>
          Save
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

// -----------------------------------------------------------------------------
// Sessions
// -----------------------------------------------------------------------------
const SESSION_KINDS: SessionKind[] = ['recording', 'writing', 'production', 'mixing', 'mastering', 'meeting', 'other']

function SessionsSection({ bundle, runs, reload }: SectionProps) {
  const now = useNow()
  const timeZone = useMemo(deviceTimeZone, [])
  const [booking, setBooking] = useState(false)
  const { sessions } = bundle
  return (
    <Section
      title="Sessions"
      aside={
        runs && !booking ? (
          <Button variant="ghost" onClick={() => setBooking(true)}>
            Book a session
          </Button>
        ) : null
      }
    >
      {booking ? <BookSession bundle={bundle} timeZone={timeZone} onDone={(saved) => (setBooking(false), saved && reload())} /> : null}
      {sessions.length === 0 && !booking ? <p className="text-muted">No sessions booked.</p> : null}
      {sessions.length ? (
        <ul className="rows">
          {sessions.map((session) => (
            <SessionRow key={session.id} session={session} now={now} timeZone={timeZone} runs={runs} reload={reload} />
          ))}
        </ul>
      ) : null}
    </Section>
  )
}

function SessionRow({
  session,
  now,
  timeZone,
  runs,
  reload,
}: {
  session: JobSession
  now: Date
  timeZone: string
  runs: boolean
  reload: () => void
}) {
  const action = useAction()
  const hours = (new Date(session.ends_at).getTime() - new Date(session.starts_at).getTime()) / 3_600_000
  const past = new Date(session.ends_at) < now

  async function setStatus(status: SessionStatus | 'delete') {
    const changed = await action.run(async () => {
      if (status === 'delete') ok(await db().from('job_sessions').delete().eq('id', session.id))
      else ok(await db().from('job_sessions').update({ status }).eq('id', session.id))
    })
    if (changed) reload()
  }

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
      <div className="min-w-0 flex-1">
        <p className={`font-medium ${session.status === 'cancelled' ? 'text-faint line-through' : ''}`}>
          {past ? formatWhen(session.starts_at, timeZone) : sessionWhen(session.starts_at, now, timeZone)}
        </p>
        <p className="text-sm text-muted">
          {SESSION_KIND_LABELS[session.kind]}, {Number.isInteger(hours) ? hours : hours.toFixed(1)} hour{hours === 1 ? '' : 's'}
          {session.place ? `, ${session.place}` : ''}
        </p>
      </div>
      {runs ? (
        <select
          className="input input-sm w-auto"
          aria-label="Session status"
          value={session.status}
          disabled={action.busy}
          onChange={(e) => void setStatus(e.target.value as SessionStatus | 'delete')}
        >
          {(Object.keys(SESSION_STATUS_LABELS) as SessionStatus[]).map((s) => (
            <option key={s} value={s}>
              {SESSION_STATUS_LABELS[s]}
            </option>
          ))}
          <option value="delete">Delete session</option>
        </select>
      ) : (
        <span className="text-sm text-muted">{SESSION_STATUS_LABELS[session.status]}</span>
      )}
      <ErrorNote message={action.error} />
    </li>
  )
}

function guessSessionKind(bundle: JobBundle): SessionKind {
  const services = new Set(bundle.lines.map((l) => l.service))
  if (services.has('recording')) return 'recording'
  if (services.has('writing')) return 'writing'
  if (services.has('production')) return 'production'
  if (services.has('mixing')) return 'mixing'
  if (services.has('mastering')) return 'mastering'
  return 'recording'
}

function BookSession({ bundle, timeZone, onDone }: { bundle: JobBundle; timeZone: string; onDone: (saved: boolean) => void }) {
  const { org } = useWorkspace()
  const action = useAction()
  const [day, setDay] = useState(addDays(dayKey(new Date(), timeZone), 1))
  const [time, setTime] = useState('14:00')
  const [hours, setHours] = useState('3')
  const [kind, setKind] = useState<SessionKind>(guessSessionKind(bundle))
  const [place, setPlace] = useState('Studio')

  async function submit(event: FormEvent) {
    event.preventDefault()
    const [h, m] = time.split(':').map(Number)
    const length = Number(hours)
    if (!day || h === undefined || m === undefined || Number.isNaN(h) || Number.isNaN(m)) return action.setError('Pick a day and a start time.')
    if (!Number.isFinite(length) || length <= 0 || length > 24) return action.setError('A session runs from a few minutes to 24 hours.')
    const starts = zonedTimeToUtc(day, h, m, 0, 0, timeZone)
    const ends = new Date(starts.getTime() + Math.round(length * 60) * 60_000)
    const saved = await action.run(async () => {
      ok(
        await db()
          .from('job_sessions')
          .insert({
            org_id: org.id,
            job_id: bundle.job.id,
            kind,
            starts_at: starts.toISOString(),
            ends_at: ends.toISOString(),
            place: place.trim() || null,
          }),
      )
    })
    if (saved) onDone(true)
  }

  return (
    <form onSubmit={submit} className="mb-4 grid gap-4 rounded-xl border border-line p-4">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Field label="Day">
          <input className="input" type="date" value={day} onChange={(e) => setDay(e.target.value)} required />
        </Field>
        <Field label="Starts">
          <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
        </Field>
        <Field label="Hours">
          <input className="input" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} />
        </Field>
        <Field label="Kind">
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value as SessionKind)}>
            {SESSION_KINDS.map((k) => (
              <option key={k} value={k}>
                {SESSION_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Where" hint={`Times are ${zoneLabel(timeZone)}.`}>
        <input className="input" value={place} onChange={(e) => setPlace(e.target.value)} maxLength={200} placeholder="Studio, remote, address" />
      </Field>
      <ErrorNote message={action.error} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" busy={action.busy}>
          Book session
        </Button>
        <Button variant="ghost" onClick={() => onDone(false)}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

// -----------------------------------------------------------------------------
// Deliveries: versions, previews, revision rounds, sign-off
// -----------------------------------------------------------------------------
export function previewUrl(path: string): string {
  return db().storage.from('previews').getPublicUrl(path).data.publicUrl
}

function DeliveriesSection({ bundle, data, runs, reload }: SectionProps) {
  const { job, versions, money } = bundle
  const [delivering, setDelivering] = useState(false)
  const over = money.revisionsUsed > job.revisions_included
  return (
    <Section
      title="Deliveries"
      aside={
        runs && !delivering ? (
          <Button variant="ghost" onClick={() => setDelivering(true)}>
            Deliver a version
          </Button>
        ) : null
      }
    >
      {versions.length ? (
        <p className={`mb-2 text-sm ${over ? 'text-danger' : 'text-muted'}`}>
          {money.revisionsUsed} of {job.revisions_included} revision round{job.revisions_included === 1 ? '' : 's'} used
          {over ? '. Extra rounds are billable under your terms.' : '.'}
        </p>
      ) : null}
      {delivering ? <DeliverForm bundle={bundle} tagPath={data.settings?.tag_path ?? null} onDone={(saved) => (setDelivering(false), saved && reload())} /> : null}
      {versions.length === 0 && !delivering ? (
        <p className="text-muted">Nothing delivered yet. Each version gets a watermarked preview the client can play from their link.</p>
      ) : null}
      {versions.length ? (
        <ul className="rows">
          {versions.map((version, index) => (
            <VersionRow key={version.id} version={version} latest={index === 0} runs={runs} reload={reload} />
          ))}
        </ul>
      ) : null}
    </Section>
  )
}

/** "Delivered 2 Dec, 8:53 pm, 3:21 long", naming the kind only when the title doesn't. */
function versionMeta(version: JobVersion, timeZone: string): string {
  const kind = VERSION_KIND_LABELS[version.kind]
  const parts = [
    version.title.toLowerCase().includes(kind.toLowerCase()) ? null : kind,
    `delivered ${formatWhen(version.created_at, timeZone)}`,
    version.preview_seconds ? `${formatSeconds(version.preview_seconds)} long` : null,
  ].filter((part): part is string => Boolean(part))
  const text = parts.join(', ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function VersionRow({ version, latest, runs, reload }: { version: JobVersion; latest: boolean; runs: boolean; reload: () => void }) {
  const timeZone = useMemo(deviceTimeZone, [])
  const action = useAction()
  const [mode, setMode] = useState<'view' | 'notes' | 'link' | 'delete'>('view')
  const [notes, setNotes] = useState(version.feedback ?? '')
  const [link, setLink] = useState(version.full_url ?? '')

  async function update(fields: Partial<Pick<JobVersion, 'feedback' | 'approved_at' | 'full_url'>>) {
    const saved = await action.run(async () => ok(await db().from('job_versions').update(fields).eq('id', version.id)))
    if (saved) {
      setMode('view')
      reload()
    }
  }

  async function remove() {
    const removed = await action.run(async () => {
      ok(await db().from('job_versions').delete().eq('id', version.id))
      if (version.preview_path) await db().storage.from('previews').remove([version.preview_path])
    })
    if (removed) reload()
  }

  return (
    <li className="py-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="font-medium">{version.title}</p>
        <p className="text-sm text-muted">{versionMeta(version, timeZone)}</p>
      </div>
      {version.note ? <p className="mt-1 whitespace-pre-line text-[0.9375rem]">{version.note}</p> : null}
      {version.preview_path ? (
        <audio className="mt-3 w-full" controls preload="none" src={previewUrl(version.preview_path)}>
          <a href={previewUrl(version.preview_path)}>Play the preview</a>
        </audio>
      ) : null}
      {version.full_url ? (
        <p className="mt-2 text-sm">
          <a className="inline-flex items-center gap-1 font-medium underline underline-offset-2" href={version.full_url} target="_blank" rel="noreferrer">
            Full-quality files <ExternalLink size={14} aria-hidden="true" />
          </a>{' '}
          <span className="text-muted">(the client sees this once paid)</span>
        </p>
      ) : null}
      {version.feedback ? (
        <div className="mt-3 rounded-lg bg-sunken px-3 py-2">
          <p className="text-sm font-medium">
            {version.feedback_from === 'client' ? 'Changes the client asked for' : 'Changes to make'}
            {version.feedback_at ? `, ${formatWhen(version.feedback_at, timeZone)}` : ''}
          </p>
          <p className="mt-1 whitespace-pre-line text-[0.9375rem]">{version.feedback}</p>
        </div>
      ) : null}
      {version.approved_at ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-ok">
          <Dot tone="green" /> Signed off {formatWhen(version.approved_at, timeZone)}
        </p>
      ) : null}

      {runs && mode === 'view' ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {latest && !version.approved_at ? (
            <>
              <Button variant="quiet" onClick={() => setMode('notes')}>
                {version.feedback ? 'Edit notes' : 'Record their notes'}
              </Button>
              <Button variant="quiet" busy={action.busy} onClick={() => void update({ approved_at: new Date().toISOString() })}>
                Mark signed off
              </Button>
            </>
          ) : null}
          <Button variant="ghost" onClick={() => setMode('link')}>
            {version.full_url ? 'Change files link' : 'Add files link'}
          </Button>
          <Button variant="ghost" onClick={() => setMode('delete')}>
            Delete
          </Button>
        </div>
      ) : null}

      {mode === 'notes' ? (
        <form
          className="mt-3 grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            void update({ feedback: notes.trim() || null })
          }}
        >
          <Field label="What they want changed" hint="For notes that came by WhatsApp or a call. Each version with notes uses one revision round.">
            <textarea className="input min-h-24" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={4000} />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" variant="primary" busy={action.busy}>
              Save notes
            </Button>
            <Button variant="ghost" onClick={() => setMode('view')}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      {mode === 'link' ? (
        <form
          className="mt-3 grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (link.trim() && !/^https:\/\/\S+$/.test(link.trim())) {
              action.setError('Paste a link that starts with https://')
              return
            }
            void update({ full_url: link.trim() || null })
          }}
        >
          <Field label="Link to the full-quality files" hint="Google Drive, Dropbox, WeTransfer … Hidden from the client until the job is paid.">
            <input className="input" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" inputMode="url" />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" variant="primary" busy={action.busy}>
              Save link
            </Button>
            <Button variant="ghost" onClick={() => setMode('view')}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      {mode === 'delete' ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <p className="text-sm">Delete {version.title} and its preview?</p>
          <Button variant="danger" busy={action.busy} onClick={() => void remove()}>
            Delete for good
          </Button>
          <Button variant="ghost" onClick={() => setMode('view')}>
            Keep it
          </Button>
        </div>
      ) : null}
      <ErrorNote message={action.error} />
    </li>
  )
}

const VERSION_KINDS: VersionKind[] = ['mix', 'master', 'stems', 'beat', 'rough', 'other']
const STAGE_TEXT: Record<PreviewStage, string> = {
  reading: 'Reading the file',
  watermarking: 'Adding the watermark',
  encoding: 'Making the preview',
}

function DeliverForm({ bundle, tagPath, onDone }: { bundle: JobBundle; tagPath: string | null; onDone: (saved: boolean) => void }) {
  const { org } = useWorkspace()
  const action = useAction()
  const next = (bundle.versions[0]?.number ?? 0) + 1
  const guessKind: VersionKind = bundle.lines.some((l) => l.service === 'mixing')
    ? 'mix'
    : bundle.lines.some((l) => l.service === 'mastering')
      ? 'master'
      : bundle.lines.some((l) => l.service === 'production' || l.service.startsWith('beat'))
        ? 'beat'
        : 'mix'
  const [kind, setKind] = useState<VersionKind>(guessKind)
  const [title, setTitle] = useState('')
  const [note, setNote] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [link, setLink] = useState('')
  const [progress, setProgress] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (link.trim() && !/^https:\/\/\S+$/.test(link.trim())) return action.setError('The files link must start with https://')
    if (!file && !link.trim()) return action.setError('Add an audio file for the preview, a link to the files, or both.')
    let uploaded: string | null = null
    const saved = await action.run(async () => {
      let previewPath: string | null = null
      let seconds: number | null = null
      if (file) {
        if (tagPath) setProgress('Loading your producer tag…')
        const tag = tagPath ? await loadTag(previewUrl(tagPath)) : null
        const preview = await makePreview(
          file,
          (stage, fraction) => setProgress(`${STAGE_TEXT[stage]}${stage === 'encoding' ? ` ${Math.round(fraction * 100)}%` : ''}…`),
          tag,
        )
        setProgress('Uploading the preview…')
        previewPath = `${bundle.job.preview_key}/${crypto.randomUUID()}.mp3`
        const upload = await db()
          .storage.from('previews')
          .upload(previewPath, preview.blob, { contentType: 'audio/mpeg', cacheControl: '31536000', upsert: false })
        if (upload.error) throw upload.error
        uploaded = previewPath
        seconds = preview.seconds
      }
      setProgress('Saving…')
      ok(
        await db()
          .from('job_versions')
          .insert({
            org_id: org.id,
            job_id: bundle.job.id,
            title: title.trim() || `${VERSION_KINDS.includes(kind) ? VERSION_KIND_LABELS[kind] : 'Version'} v${next}`,
            kind,
            note: note.trim() || null,
            preview_path: previewPath,
            preview_seconds: seconds,
            full_url: link.trim() || null,
          }),
      )
    })
    setProgress(null)
    if (!saved && uploaded) await db().storage.from('previews').remove([uploaded])
    if (saved) onDone(true)
  }

  return (
    <form onSubmit={submit} className="mb-4 grid gap-4 rounded-xl border border-line p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="What it is">
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value as VersionKind)}>
            {VERSION_KINDS.map((k) => (
              <option key={k} value={k}>
                {VERSION_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Title">
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={`${VERSION_KIND_LABELS[kind]} v${next}`} maxLength={120} />
        </Field>
      </div>
      <Field label="Note to the client" hint="What changed, what to listen for.">
        <textarea className="input min-h-20" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
      </Field>
      <Field
        label="Audio for the preview"
        hint="WAV, MP3, FLAC or M4A. Your browser makes a watermarked MP3 from it; the original never leaves your computer."
      >
        <input className="input" type="file" accept="audio/*,.wav,.aif,.aiff,.flac,.mp3,.m4a" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </Field>
      <Field label="Link to the full-quality files" hint="Drive, Dropbox, WeTransfer … The client only sees it once the job is paid.">
        <input className="input" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" inputMode="url" />
      </Field>
      {progress ? <p className="text-sm text-muted" role="status">{progress}</p> : null}
      <ErrorNote message={action.error} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" busy={action.busy}>
          Deliver
        </Button>
        <Button variant="ghost" onClick={() => onDone(false)} disabled={action.busy}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

// -----------------------------------------------------------------------------
// Beat licences sold on this job
// -----------------------------------------------------------------------------
function LicencesSection({ bundle, data, runs, reload }: SectionProps) {
  const { org } = useWorkspace()
  const licences = data.licences.filter((l) => l.job_id === bundle.job.id)
  const [adding, setAdding] = useState(false)
  const sellsBeat = bundle.lines.some((l) => l.service === 'beat_lease' || l.service === 'beat_exclusive')
  if (!licences.length && !sellsBeat && !adding) {
    return runs && data.beats.length ? (
      <Section title="Beat licences">
        <Button variant="ghost" onClick={() => setAdding(true)}>
          Add a beat licence
        </Button>
      </Section>
    ) : null
  }
  const licensor = data.settings?.business_name?.trim() || org.name
  const beats = new Map(data.beats.map((b) => [b.id, b]))
  return (
    <Section
      title="Beat licences"
      aside={
        runs && !adding ? (
          <Button variant="ghost" onClick={() => setAdding(true)}>
            Add a licence
          </Button>
        ) : null
      }
    >
      {adding ? <NewLicenceForm bundle={bundle} data={data} onDone={(saved) => (setAdding(false), saved && reload())} /> : null}
      {licences.length === 0 && !adding ? (
        <p className="text-muted">
          {data.beats.length ? 'No licence yet. Add one so the buyer can sign it from their link.' : 'Add the beat on the Beats page first, then its licence here.'}
        </p>
      ) : null}
      <ul className="rows">
        {licences.map((licence) => (
          <LicenceRow key={licence.id} licence={licence} view={licenceView(licence, beats.get(licence.beat_id), licensor)} runs={runs} reload={reload} />
        ))}
      </ul>
    </Section>
  )
}

function LicenceRow({ licence, view, runs, reload }: { licence: Licence; view: LicenceView; runs: boolean; reload: () => void }) {
  const action = useAction()
  const [mode, setMode] = useState<'view' | 'edit' | 'issue' | 'void' | 'delete'>('view')
  const [reason, setReason] = useState('')
  const tone = licence.status === 'signed' ? 'green' : licence.status === 'issued' ? 'amber' : 'none'

  async function issue() {
    const done = await action.run(async () => {
      value(await db().rpc('issue_licence', { p_licence: licence.id }))
    })
    if (done) (setMode('view'), reload())
  }
  async function voidIt(event: FormEvent) {
    event.preventDefault()
    const done = await action.run(async () => {
      value(await db().rpc('void_licence', { p_licence: licence.id, p_reason: reason.trim() }))
    })
    if (done) (setMode('view'), reload())
  }
  async function remove() {
    const done = await action.run(async () => ok(await db().from('beat_licences').delete().eq('id', licence.id)))
    if (done) reload()
  }

  return (
    <li className="py-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="font-medium">
          {licenceLabel(licence.number)}: {KIND_LABELS[licence.kind]} of {view.beat_title}
        </p>
        <p className="flex items-center gap-1.5 text-sm text-muted">
          <Dot tone={tone} />
          {STATUS_LABELS[licence.status]}
        </p>
      </div>
      <p className="text-sm text-muted">
        To {licence.licensee_name}
        {licence.artist_name ? ` (${licence.artist_name})` : ''}, {formatMoney(licence.price_cents, licence.currency)}
        {licence.void_reason ? `. Voided: ${licence.void_reason}` : ''}
      </p>

      {mode === 'edit' ? (
        <LicenceTermsForm licence={licence} onDone={(saved) => (setMode('view'), saved && reload())} />
      ) : (
        <details className="mt-3" open={licence.status === 'draft'}>
          <summary className="cursor-pointer text-sm font-medium text-muted">Read the licence</summary>
          <div className="mt-3 rounded-xl border border-line p-4">
            <LicenceDocument view={view} />
          </div>
          {licence.status !== 'draft' ? (
            <div className="mt-2">
              <PrintLicenceButton id={licence.id} />
            </div>
          ) : null}
        </details>
      )}

      {runs && mode === 'view' ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {licence.status === 'draft' ? (
            <>
              <Button variant="primary" onClick={() => setMode('issue')}>
                Issue it
              </Button>
              <Button variant="quiet" onClick={() => setMode('edit')}>
                Change the terms
              </Button>
              <Button variant="ghost" onClick={() => setMode('delete')}>
                Delete draft
              </Button>
            </>
          ) : licence.status !== 'void' ? (
            <Button variant="ghost" onClick={() => setMode('void')}>
              Void it
            </Button>
          ) : null}
        </div>
      ) : null}
      {mode === 'issue' ? (
        <div className="mt-3 rounded-xl bg-sunken p-4">
          <p className="font-medium">Issue {KIND_LABELS[licence.kind].toLowerCase()} licence?</p>
          <p className="mt-1 text-sm text-muted">
            It gets the next licence number and its terms lock. The buyer can then read and sign it from their link.
            {licence.kind === 'exclusive' ? ' The beat comes off sale for good unless you void this.' : ''}
          </p>
          <div className="mt-3 flex gap-2">
            <Button variant="primary" busy={action.busy} onClick={() => void issue()}>
              Issue
            </Button>
            <Button variant="ghost" onClick={() => setMode('view')}>
              Not yet
            </Button>
          </div>
        </div>
      ) : null}
      {mode === 'void' ? (
        <form onSubmit={voidIt} className="mt-3 grid gap-3 rounded-xl bg-sunken p-4">
          <Field label="Why is it being voided?" hint="The buyer sees it marked void. Issue a new licence if the deal changed.">
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" variant="danger" busy={action.busy}>
              Void licence
            </Button>
            <Button variant="ghost" onClick={() => setMode('view')}>
              Keep it
            </Button>
          </div>
        </form>
      ) : null}
      {mode === 'delete' ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <p className="text-sm">Delete this draft?</p>
          <Button variant="danger" busy={action.busy} onClick={() => void remove()}>
            Delete
          </Button>
          <Button variant="ghost" onClick={() => setMode('view')}>
            Keep it
          </Button>
        </div>
      ) : null}
      <ErrorNote message={action.error} />
    </li>
  )
}

function NewLicenceForm({ bundle, data, onDone }: { bundle: JobBundle; data: StudioData; onDone: (saved: boolean) => void }) {
  const { org } = useWorkspace()
  const action = useAction()
  const open = data.beats.filter((b) => beatAvailability(b).open)
  const [beatId, setBeatId] = useState(open[0]?.id ?? '')
  const [kind, setKind] = useState<LicenceKind>(bundle.lines.some((l) => l.service === 'beat_exclusive') ? 'exclusive' : 'lease')
  const beat = open.find((b) => b.id === beatId)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!beat) return action.setError('Pick a beat that’s still for sale.')
    const line = bundle.lines.find((l) => l.service === (kind === 'lease' ? 'beat_lease' : 'beat_exclusive'))
    const price = line ? lineTotal(line) : ((kind === 'lease' ? beat.lease_price_cents : beat.exclusive_price_cents) ?? 0)
    const saved = await action.run(async () =>
      ok(
        await db()
          .from('beat_licences')
          .insert({
            org_id: org.id,
            beat_id: beat.id,
            job_id: bundle.job.id,
            kind,
            licensee_name: bundle.client?.name ?? 'Client',
            currency: line ? bundle.job.currency : beat.currency,
            price_cents: price,
            credit_line: data.settings?.business_name ? `Prod. by ${data.settings.business_name}` : null,
            ...DEFAULT_TERMS[kind],
          }),
      ),
    )
    if (saved) onDone(true)
  }

  if (!open.length) {
    return (
      <div className="mb-4 rounded-xl border border-line p-4">
        <p className="text-muted">No beats are for sale. Add one on the <a className="underline" href="#/studio/beats">Beats page</a>.</p>
        <Button variant="ghost" className="mt-2" onClick={() => onDone(false)}>
          Close
        </Button>
      </div>
    )
  }
  return (
    <form onSubmit={submit} className="mb-4 grid gap-4 rounded-xl border border-line p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Beat">
          <select className="input" value={beatId} onChange={(e) => setBeatId(e.target.value)}>
            {open.map((b) => (
              <option key={b.id} value={b.id}>
                {b.title}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Licence">
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value as LicenceKind)}>
            <option value="lease">Lease (non-exclusive)</option>
            <option value="exclusive">Exclusive</option>
          </select>
        </Field>
      </div>
      <p className="text-sm text-muted">It starts as a draft with your usual terms. You can change them before issuing.</p>
      <ErrorNote message={action.error} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" busy={action.busy}>
          Draft the licence
        </Button>
        <Button variant="ghost" onClick={() => onDone(false)}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function limitInput(limit: number | null): string {
  return limit === null ? '' : String(limit)
}

function LicenceTermsForm({ licence, onDone }: { licence: Licence; onDone: (saved: boolean) => void }) {
  const action = useAction()
  const [kind, setKind] = useState<LicenceKind>(licence.kind)
  const [licensee, setLicensee] = useState(licence.licensee_name)
  const [artist, setArtist] = useState(licence.artist_name ?? '')
  const [song, setSong] = useState(licence.song_title ?? '')
  const [price, setPrice] = useState(moneyInput(licence.price_cents))
  const [streams, setStreams] = useState(limitInput(licence.stream_limit))
  const [sales, setSales] = useState(limitInput(licence.sales_limit))
  const [videos, setVideos] = useState(limitInput(licence.video_limit))
  const [radio, setRadio] = useState(licence.radio)
  const [live, setLive] = useState(licence.live_shows)
  const [years, setYears] = useState(licence.term_years ? String(licence.term_years) : '')
  const [publishing, setPublishing] = useState(String(licence.publishing_percent))
  const [master, setMaster] = useState(String(licence.master_percent))
  const [credit, setCredit] = useState(licence.credit_line ?? '')
  const [law, setLaw] = useState(licence.governing_law ?? '')
  const [extra, setExtra] = useState(licence.extra_terms ?? '')

  function switchKind(next: LicenceKind) {
    setKind(next)
    const terms = DEFAULT_TERMS[next]
    setStreams(limitInput(terms.stream_limit))
    setSales(limitInput(terms.sales_limit))
    setVideos(limitInput(terms.video_limit))
    setYears(terms.term_years ? String(terms.term_years) : '')
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!licensee.trim()) return action.setError('Add the buyer’s legal name.')
    const cents = parseMoney(price)
    if (cents === null) return action.setError('The price is an amount like 50 or 1,500.')
    const limits = [parseLimit(streams), parseLimit(sales), parseLimit(videos)]
    if (limits.includes('bad')) return action.setError('Limits are whole numbers. Leave one empty for unlimited.')
    const [streamLimit, salesLimit, videoLimit] = limits as (number | null)[]
    if (streamLimit === 0 || salesLimit === 0) return action.setError('Stream and sales limits must be above 0. Leave empty for unlimited.')
    const term = years.trim() ? Number(years) : null
    if (term !== null && (!Number.isInteger(term) || term < 1 || term > 99)) return action.setError('The term is 1 to 99 years, or empty for no end.')
    const pub = Number(publishing)
    const mas = Number(master)
    if (!(pub >= 0 && pub <= 100) || !(mas >= 0 && mas <= 100)) return action.setError('Shares are percentages from 0 to 100.')
    const saved = await action.run(async () =>
      ok(
        await db()
          .from('beat_licences')
          .update({
            kind,
            licensee_name: licensee.trim(),
            artist_name: artist.trim() || null,
            song_title: song.trim() || null,
            price_cents: cents,
            stream_limit: streamLimit ?? null,
            sales_limit: salesLimit ?? null,
            video_limit: videoLimit ?? null,
            radio,
            live_shows: live,
            term_years: term,
            publishing_percent: pub,
            master_percent: mas,
            credit_line: credit.trim() || null,
            governing_law: law.trim() || null,
            extra_terms: extra.trim() || null,
          })
          .eq('id', licence.id),
      ),
    )
    if (saved) onDone(true)
  }

  return (
    <form onSubmit={submit} className="mt-3 grid gap-4 rounded-xl border border-line p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Licence">
          <select className="input" value={kind} onChange={(e) => switchKind(e.target.value as LicenceKind)}>
            <option value="lease">Lease (non-exclusive)</option>
            <option value="exclusive">Exclusive</option>
          </select>
        </Field>
        <Field label={`Price (${licence.currency})`}>
          <input className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
        <Field label="Buyer’s legal name">
          <input className="input" value={licensee} onChange={(e) => setLicensee(e.target.value)} maxLength={160} />
        </Field>
        <Field label="Artist name, if different">
          <input className="input" value={artist} onChange={(e) => setArtist(e.target.value)} maxLength={120} />
        </Field>
        <Field label="Song title, if known">
          <input className="input" value={song} onChange={(e) => setSong(e.target.value)} maxLength={200} />
        </Field>
        <Field label="Credit line" hint="Like “Prod. by Fyba”.">
          <input className="input" value={credit} onChange={(e) => setCredit(e.target.value)} maxLength={200} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Field label="Streams" hint="Empty = unlimited">
          <input className="input" inputMode="numeric" value={streams} onChange={(e) => setStreams(e.target.value)} />
        </Field>
        <Field label="Sales" hint="Empty = unlimited">
          <input className="input" inputMode="numeric" value={sales} onChange={(e) => setSales(e.target.value)} />
        </Field>
        <Field label="Music videos" hint="Empty = unlimited">
          <input className="input" inputMode="numeric" value={videos} onChange={(e) => setVideos(e.target.value)} />
        </Field>
        <Field label="Years" hint="Empty = no end">
          <input className="input" inputMode="numeric" value={years} onChange={(e) => setYears(e.target.value)} />
        </Field>
      </div>
      <div className="flex flex-wrap gap-5">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={radio} onChange={(e) => setRadio(e.target.checked)} /> Radio and TV
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} /> Live shows
        </label>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Field label="Your publishing share (%)">
          <input className="input" inputMode="decimal" value={publishing} onChange={(e) => setPublishing(e.target.value)} />
        </Field>
        <Field label="Your master royalty (%)">
          <input className="input" inputMode="decimal" value={master} onChange={(e) => setMaster(e.target.value)} />
        </Field>
        <Field label="Laws of">
          <input className="input" value={law} onChange={(e) => setLaw(e.target.value)} maxLength={80} placeholder="Jamaica" />
        </Field>
      </div>
      <Field label="Anything else agreed">
        <textarea className="input min-h-16" value={extra} onChange={(e) => setExtra(e.target.value)} maxLength={4000} />
      </Field>
      <ErrorNote message={action.error} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" busy={action.busy}>
          Save terms
        </Button>
        <Button variant="ghost" onClick={() => onDone(false)}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

// -----------------------------------------------------------------------------
// Money: payments, invoice, releasing files
// -----------------------------------------------------------------------------
const METHODS: PaymentMethod[] = ['bank_transfer', 'cash', 'card', 'paypal', 'lynk', 'wise', 'zelle', 'cash_app', 'other']

function MoneySection({ bundle, data, runs, reload }: SectionProps) {
  const { job, money, payments } = bundle
  const action = useAction()
  const [recording, setRecording] = useState(false)
  const paidUp = money.total > 0 && money.balance <= 0

  async function issueInvoice() {
    const issued = await action.run(async () => {
      value(await db().rpc('issue_invoice', { p_job: job.id }))
    })
    if (issued) reload()
  }

  async function setUnlock(unlock: boolean) {
    const saved = await action.run(async () => ok(await db().from('jobs').update({ unlock_files: unlock }).eq('id', job.id)))
    if (saved) reload()
  }

  return (
    <Section
      title="Money"
      aside={
        runs && !recording && money.total > 0 ? (
          <Button variant="ghost" onClick={() => setRecording(true)}>
            Record a payment
          </Button>
        ) : null
      }
    >
      {money.total > 0 ? (
        <dl className="grid max-w-sm gap-1.5 text-[0.9375rem]">
          <Amount label="Total" value={formatMoney(money.total, job.currency)} />
          <Amount label="Paid" value={formatMoney(money.paid, job.currency)} />
          <Amount
            label={money.balance < 0 ? 'Overpaid' : 'Balance'}
            value={formatMoney(Math.abs(money.balance), job.currency)}
            strong
          />
        </dl>
      ) : (
        <p className="text-muted">Price the quote first. Payments and the invoice follow from it.</p>
      )}

      {recording ? <PaymentForm bundle={bundle} onDone={(saved) => (setRecording(false), saved && reload())} /> : null}

      {data.claims.filter((c) => c.job_id === job.id).map((claim) => (
        <ClaimRow key={claim.id} claim={claim} currency={job.currency} runs={runs} reload={reload} />
      ))}

      {payments.length ? (
        <ul className="rows mt-4">
          {payments.map((payment) => (
            <PaymentRow key={payment.id} payment={payment} currency={job.currency} runs={runs} reload={reload} />
          ))}
        </ul>
      ) : null}

      {money.total > 0 ? (
        <div className="mt-5 grid gap-3">
          {job.invoice_number ? (
            <p className="text-sm">
              Invoice <span className="font-medium">{invoiceLabel(data.settings, job.invoice_number)}</span>
              {job.invoiced_on ? `, issued ${formatDay(job.invoiced_on, true)}` : ''}.{' '}
              <a className="font-medium underline underline-offset-2" href={clientLink(job.client_token)} target="_blank" rel="noreferrer">
                Open it
              </a>
            </p>
          ) : runs ? (
            <div>
              <Button variant="quiet" busy={action.busy} onClick={() => void issueInvoice()}>
                Issue invoice
              </Button>
            </div>
          ) : null}
          {runs && bundle.versions.some((v) => v.full_url) && !paidUp ? (
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="check mt-0.5"
                checked={job.unlock_files}
                disabled={action.busy}
                onChange={(e) => void setUnlock(e.target.checked)}
              />
              <span>
                Release the full-quality files before the balance is paid
                <span className="block text-muted">For clients you trust to pay later.</span>
              </span>
            </label>
          ) : null}
        </div>
      ) : null}
      <ErrorNote message={action.error} />
    </Section>
  )
}

/** A client said "I've paid" from their link. It counts only once the studio confirms it. */
function ClaimRow({ claim, currency, runs, reload }: { claim: PaymentClaim; currency: string; runs: boolean; reload: () => void }) {
  const action = useAction()
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const [amount, setAmount] = useState(moneyInput(claim.amount_cents))

  async function confirm() {
    const cents = parseMoney(amount)
    if (!cents) return action.setError('Enter the amount that arrived.')
    const done = await action.run(async () => {
      value(await db().rpc('confirm_payment_claim', { p_claim: claim.id, p_amount_cents: cents }))
    })
    if (done) reload()
  }
  async function reject() {
    const done = await action.run(async () => {
      const result = await db().rpc('reject_payment_claim', { p_claim: claim.id, p_reason: reason.trim() || null })
      if (result.error) throw result.error
    })
    if (done) reload()
  }

  return (
    <div className="mt-4 grid gap-3 rounded-xl bg-sunken p-4">
      <p>
        <span className="font-medium">
          {claim.payer_name} says they paid {formatMoney(claim.amount_cents, currency)} by {CLAIM_METHOD_LABELS[claim.method]}
        </span>
        <span className="block text-sm text-muted">
          {formatDay(claim.created_at.slice(0, 10), true)}
          {claim.reference ? `, ref ${claim.reference}` : ''}. Check that it arrived before you confirm it.
        </span>
      </p>
      {runs ? (
        rejecting ? (
          <div className="grid gap-2">
            <Field label="Why not?" hint="Kept with the job. The client isn’t told automatically.">
              <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
            </Field>
            <div className="flex gap-2">
              <Button variant="danger" busy={action.busy} onClick={() => void reject()}>
                It didn’t arrive
              </Button>
              <Button variant="ghost" onClick={() => setRejecting(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-end gap-2">
            <Field label={`Amount that arrived (${currency})`} className="w-40">
              <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <Button variant="primary" busy={action.busy} onClick={() => void confirm()}>
              Confirm it arrived
            </Button>
            <Button variant="ghost" onClick={() => setRejecting(true)}>
              It didn’t arrive
            </Button>
          </div>
        )
      ) : null}
      <ErrorNote message={action.error} />
    </div>
  )
}

function PaymentRow({
  payment,
  currency,
  runs,
  reload,
}: {
  payment: JobBundle['payments'][number]
  currency: string
  runs: boolean
  reload: () => void
}) {
  const action = useAction()
  const [confirm, setConfirm] = useState(false)
  async function remove() {
    const removed = await action.run(async () => ok(await db().from('job_payments').delete().eq('id', payment.id)))
    if (removed) reload()
  }
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          {PAYMENT_KIND_LABELS[payment.kind]} by {METHOD_LABELS[payment.method].toLowerCase().replace('paypal', 'PayPal').replace('lynk', 'Lynk')}
        </p>
        <p className="text-sm text-muted">
          {formatDay(payment.paid_on, true)}
          {payment.reference ? `, ref ${payment.reference}` : ''}
        </p>
      </div>
      <p className={`font-medium tabular-nums ${payment.kind === 'refund' ? 'text-danger' : ''}`}>
        {payment.kind === 'refund' ? '-' : ''}
        {formatMoney(payment.amount_cents, currency)}
      </p>
      {runs ? (
        confirm ? (
          <span className="flex gap-1">
            <Button variant="danger" busy={action.busy} onClick={() => void remove()}>
              Delete
            </Button>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              Keep
            </Button>
          </span>
        ) : (
          <Button variant="ghost" onClick={() => setConfirm(true)}>
            Remove
          </Button>
        )
      ) : null}
      <ErrorNote message={action.error} />
    </li>
  )
}

function PaymentForm({ bundle, onDone }: { bundle: JobBundle; onDone: (saved: boolean) => void }) {
  const { org } = useWorkspace()
  const action = useAction()
  const { money, job } = bundle
  const depositDue = money.deposit > 0 && money.paid < money.deposit
  const [kind, setKind] = useState<PaymentKind>(depositDue && money.paid === 0 ? 'deposit' : 'payment')
  const [amount, setAmount] = useState(moneyInput(depositDue ? money.deposit - money.paid : Math.max(money.balance, 0)))
  const [method, setMethod] = useState<PaymentMethod>('bank_transfer')
  const [reference, setReference] = useState('')
  const [paidOn, setPaidOn] = useState(dayKey(new Date(), deviceTimeZone()))

  async function submit(event: FormEvent) {
    event.preventDefault()
    const cents = parseMoney(amount)
    if (!cents) return action.setError('Enter the amount received, like 150 or 25000.')
    const saved = await action.run(async () => {
      ok(
        await db()
          .from('job_payments')
          .insert({ org_id: org.id, job_id: job.id, kind, amount_cents: cents, method, reference: reference.trim() || null, paid_on: paidOn }),
      )
    })
    if (saved) onDone(true)
  }

  return (
    <form onSubmit={submit} className="mt-4 grid gap-4 rounded-xl border border-line p-4">
      <div className="seg w-fit" role="group" aria-label="Kind of payment">
        {(['deposit', 'payment', 'refund'] as PaymentKind[]).map((k) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>
            {PAYMENT_KIND_LABELS[k]}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Field label={`Amount (${job.currency})`}>
          <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="How">
          <select className="input" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {METHODS.map((m) => (
              <option key={m} value={m}>
                {METHOD_LABELS[m]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Date">
          <input className="input" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
        </Field>
        <Field label="Reference">
          <input className="input" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} />
        </Field>
      </div>
      <ErrorNote message={action.error} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" busy={action.busy}>
          {kind === 'refund' ? 'Record refund' : 'Record payment'}
        </Button>
        <Button variant="ghost" onClick={() => onDone(false)}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

// -----------------------------------------------------------------------------
// The client link
// -----------------------------------------------------------------------------
function ClientLinkSection({ bundle, runs, reload }: SectionProps) {
  const { job, client } = bundle
  const action = useAction()
  const [copied, copy] = useCopy()
  const [confirmReset, setConfirmReset] = useState(false)
  const link = clientLink(job.client_token)
  const wa = whatsappLink(client?.phone, `Here’s the link for “${job.title}”: ${link}`)

  async function reset() {
    const done = await action.run(async () => {
      value(await db().rpc('reset_client_link', { p_job: job.id }))
    })
    if (done) {
      setConfirmReset(false)
      reload()
    }
  }

  return (
    <Section title="Client link">
      <p className="max-w-[62ch] text-muted">
        One link for everything: the quote to accept, session times, previews to play, notes on each version, sign-off, the invoice,
        and the full-quality files once it’s paid. No sign-up for them.
      </p>
      <p className="mt-3 truncate rounded-lg bg-sunken px-3 py-2 font-mono text-sm">{link}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="quiet" onClick={() => copy(link, 'link')}>
          <Copy size={16} aria-hidden="true" /> {copied === 'link' ? 'Copied' : 'Copy link'}
        </Button>
        <a className="btn btn-quiet" href={link} target="_blank" rel="noreferrer">
          <ExternalLink size={16} aria-hidden="true" /> See what they see
        </a>
        {wa ? (
          <a className="btn btn-quiet" href={wa} target="_blank" rel="noreferrer">
            <MessageCircle size={16} aria-hidden="true" /> Send on WhatsApp
          </a>
        ) : null}
        {runs && !confirmReset ? (
          <Button variant="ghost" onClick={() => setConfirmReset(true)}>
            Make a new link
          </Button>
        ) : null}
      </div>
      {confirmReset ? (
        <div className="mt-3 rounded-xl border border-line p-4">
          <p className="font-medium">The old link stops working straight away.</p>
          <p className="mt-1 text-sm text-muted">Use this if a link was shared with the wrong person.</p>
          <div className="mt-3 flex gap-2">
            <Button variant="danger" busy={action.busy} onClick={() => void reset()}>
              Make a new link
            </Button>
            <Button variant="ghost" onClick={() => setConfirmReset(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
      <ErrorNote message={action.error} />
    </Section>
  )
}

// -----------------------------------------------------------------------------
// Details: the request, private notes, editing and deleting
// -----------------------------------------------------------------------------
const SOURCES: JobSource[] = ['whatsapp', 'instagram', 'email', 'phone', 'referral', 'in_person', 'website', 'other']

function DetailsSection({ bundle, runs, reload }: SectionProps) {
  const { artists } = useWorkspace()
  const { job, client, payments } = bundle
  const action = useAction()
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [done, setDone] = useState(false)
  const [title, setTitle] = useState(job.title)
  const [source, setSource] = useState<JobSource>(job.source)
  const [request, setRequest] = useState(job.request ?? '')
  const [notes, setNotes] = useState(job.notes ?? '')
  const [dueOn, setDueOn] = useState(job.due_on ?? '')
  const [artistId, setArtistId] = useState(job.artist_id ?? '')
  const [phone, setPhone] = useState(client?.phone ?? '')
  const [email, setEmail] = useState(client?.email ?? '')
  const [instagram, setInstagram] = useState(client?.instagram ?? '')

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!title.trim()) return action.setError('The job needs a title.')
    const saved = await action.run(async () => {
      ok(
        await db()
          .from('jobs')
          .update({
            title: title.trim(),
            source,
            request: request.trim() || null,
            notes: notes.trim() || null,
            due_on: dueOn || null,
            artist_id: artistId || null,
          })
          .eq('id', job.id),
      )
      if (client) {
        ok(
          await db()
            .from('clients')
            .update({ phone: phone.trim() || null, email: email.trim() || null, instagram: instagram.trim() || null })
            .eq('id', client.id),
        )
      }
    })
    if (saved) {
      setEditing(false)
      setDone(true)
      reload()
    }
  }

  async function remove() {
    const removed = await action.run(async () => {
      if (bundle.versions.some((v) => v.preview_path)) {
        await db()
          .storage.from('previews')
          .remove(bundle.versions.flatMap((v) => (v.preview_path ? [v.preview_path] : [])))
      }
      ok(await db().from('jobs').delete().eq('id', job.id))
    })
    if (removed) {
      window.location.hash = '/studio'
      reload()
    }
  }

  return (
    <Section
      title="Details"
      aside={
        runs && !editing ? (
          <Button variant="ghost" onClick={() => (setEditing(true), setDone(false))}>
            Edit
          </Button>
        ) : null
      }
    >
      {!editing ? (
        <div className="grid gap-4">
          {job.request ? (
            <div>
              <p className="field-label">Their message</p>
              <p className="mt-1 whitespace-pre-line">{job.request}</p>
            </div>
          ) : null}
          {job.notes ? (
            <div>
              <p className="field-label">Private notes</p>
              <p className="mt-1 whitespace-pre-line">{job.notes}</p>
            </div>
          ) : null}
          <p className="text-sm text-muted">
            {job.due_on ? `Needed by ${formatDay(job.due_on, true)}. ` : ''}
            {client?.phone ? `${client.phone}. ` : ''}
            {client?.email ? `${client.email}. ` : ''}
            Logged {formatInstantDay(job.created_at, deviceTimeZone(), true)}.
          </p>
          {done ? <Note>Saved.</Note> : null}
        </div>
      ) : (
        <form onSubmit={save} className="grid gap-4">
          <Field label="What they want">
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Where it came from">
              <select className="input" value={source} onChange={(e) => setSource(e.target.value as JobSource)}>
                {SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {SOURCE_LABELS[s]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Needed by">
              <input className="input" type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
            </Field>
            {artists.length ? (
              <Field label="For one of your artists">
                <select className="input" value={artistId} onChange={(e) => setArtistId(e.target.value)}>
                  <option value="">No, an outside client</option>
                  {artists.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </Field>
            ) : null}
          </div>
          <Field label="Their message">
            <textarea className="input min-h-24" value={request} onChange={(e) => setRequest(e.target.value)} maxLength={4000} />
          </Field>
          <Field label="Private notes" hint="Only you see these. Never on the client link.">
            <textarea className="input min-h-20" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={4000} />
          </Field>
          {client ? (
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label={`${client.name}’s WhatsApp or phone`}>
                <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
              </Field>
              <Field label="Email">
                <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>
              <Field label="Instagram">
                <input className="input" value={instagram} onChange={(e) => setInstagram(e.target.value)} />
              </Field>
            </div>
          ) : null}
          <ErrorNote message={action.error} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" busy={action.busy}>
              Save
            </Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            {payments.length === 0 ? (
              confirmDelete ? (
                <Button variant="danger" className="ml-auto" busy={action.busy} onClick={() => void remove()}>
                  Delete this job for good
                </Button>
              ) : (
                <Button variant="ghost" className="ml-auto" onClick={() => setConfirmDelete(true)}>
                  Delete job
                </Button>
              )
            ) : null}
          </div>
          {payments.length ? (
            <p className="text-sm text-muted">Jobs with payments stay in your records. Mark it as didn’t go ahead instead.</p>
          ) : null}
        </form>
      )}
    </Section>
  )
}

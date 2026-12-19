// The studio desk: row shapes (matching supabase/migrations/20261203000002_studio.sql),
// labels, money maths that mirrors the job_money view, and what each job needs next.
import type { Beat, Licence } from './beats'
import type { PaymentClaim } from './royalties'
import { formatMoney } from './money'
import { addDays, dayKey, daysBetween, formatClock } from './time'

export type StudioService =
  | 'production'
  | 'beat_lease'
  | 'beat_exclusive'
  | 'writing'
  | 'recording'
  | 'mixing'
  | 'mastering'
  | 'feature'
  | 'other'
export type JobStage = 'inquiry' | 'quoted' | 'booked' | 'in_progress' | 'delivered' | 'done' | 'lost'
export type RateUnit = 'song' | 'hour' | 'session' | 'verse' | 'beat' | 'job'
export type JobSource = 'whatsapp' | 'instagram' | 'email' | 'phone' | 'referral' | 'in_person' | 'website' | 'other'
export type SessionKind = 'recording' | 'writing' | 'production' | 'mixing' | 'mastering' | 'meeting' | 'other'
export type SessionStatus = 'booked' | 'done' | 'cancelled' | 'no_show'
export type VersionKind = 'mix' | 'master' | 'stems' | 'beat' | 'rough' | 'other'
export type PaymentKind = 'deposit' | 'payment' | 'refund'
export type PaymentMethod = 'bank_transfer' | 'cash' | 'card' | 'paypal' | 'lynk' | 'wise' | 'zelle' | 'cash_app' | 'other'

export interface StudioSettings {
  org_id: string
  business_name: string | null
  default_currency: string
  deposit_percent: number
  revisions_included: number
  quote_valid_days: number
  payment_instructions: string | null
  terms: string | null
  invoice_prefix: string
  invoice_start: number
  tag_key: string
  tag_path: string | null
  paypal_me: string | null
  pay_link: string | null
  pay_link_label: string | null
}

export interface Rate {
  id: string
  org_id: string
  service: StudioService
  name: string
  unit: RateUnit
  currency: string
  price_cents: number
  floor_cents: number | null
  active: boolean
  position: number
  notes: string | null
}

export interface Client {
  id: string
  org_id: string
  name: string
  email: string | null
  phone: string | null
  instagram: string | null
  country: string | null
  notes: string | null
  created_at: string
}

export interface Job {
  id: string
  org_id: string
  client_id: string
  artist_id: string | null
  title: string
  source: JobSource
  request: string | null
  stage: JobStage
  currency: string
  discount_cents: number
  deposit_percent: number
  revisions_included: number
  due_on: string | null
  quote_valid_until: string | null
  quote_sent_at: string | null
  accepted_at: string | null
  accepted_name: string | null
  invoice_number: number | null
  invoiced_on: string | null
  unlock_files: boolean
  closed_at: string | null
  lost_reason: string | null
  notes: string | null
  client_token: string
  preview_key: string
  created_at: string
  updated_at: string
}

export interface JobLine {
  id: string
  org_id: string
  job_id: string
  position: number
  service: StudioService
  description: string
  quantity: number
  unit: RateUnit
  unit_price_cents: number
  floor_cents: number | null
  rate_id: string | null
  created_at: string
}

export interface JobSession {
  id: string
  org_id: string
  job_id: string
  kind: SessionKind
  starts_at: string
  ends_at: string
  place: string | null
  status: SessionStatus
  notes: string | null
}

export interface JobVersion {
  id: string
  org_id: string
  job_id: string
  number: number
  title: string
  kind: VersionKind
  note: string | null
  preview_path: string | null
  preview_seconds: number | null
  full_url: string | null
  feedback: string | null
  feedback_at: string | null
  feedback_from: 'client' | 'studio' | null
  approved_at: string | null
  created_at: string
}

export interface JobPayment {
  id: string
  org_id: string
  job_id: string
  kind: PaymentKind
  amount_cents: number
  method: PaymentMethod
  reference: string | null
  paid_on: string
  note: string | null
  created_at: string
}

export interface StudioData {
  settings: StudioSettings | null
  rates: Rate[]
  clients: Client[]
  jobs: Job[]
  lines: JobLine[]
  sessions: JobSession[]
  versions: JobVersion[]
  payments: JobPayment[]
  beats: Beat[]
  licences: Licence[]
  /** Payments clients said they made from their link, waiting for the studio to confirm. */
  claims: PaymentClaim[]
}

export const STUDIO_COLUMNS = {
  settings:
    'org_id, business_name, default_currency, deposit_percent, revisions_included, quote_valid_days, payment_instructions, terms, invoice_prefix, invoice_start, tag_key, tag_path, paypal_me, pay_link, pay_link_label',
  rates: 'id, org_id, service, name, unit, currency, price_cents, floor_cents, active, position, notes',
  clients: 'id, org_id, name, email, phone, instagram, country, notes, created_at',
  jobs:
    'id, org_id, client_id, artist_id, title, source, request, stage, currency, discount_cents, deposit_percent, revisions_included, due_on, quote_valid_until, quote_sent_at, accepted_at, accepted_name, invoice_number, invoiced_on, unlock_files, closed_at, lost_reason, notes, client_token, preview_key, created_at, updated_at',
  lines: 'id, org_id, job_id, position, service, description, quantity, unit, unit_price_cents, floor_cents, rate_id, created_at',
  sessions: 'id, org_id, job_id, kind, starts_at, ends_at, place, status, notes',
  versions:
    'id, org_id, job_id, number, title, kind, note, preview_path, preview_seconds, full_url, feedback, feedback_at, feedback_from, approved_at, created_at',
  payments: 'id, org_id, job_id, kind, amount_cents, method, reference, paid_on, note, created_at',
} as const

export const SERVICE_LABELS: Record<StudioService, string> = {
  production: 'Production',
  beat_lease: 'Beat lease',
  beat_exclusive: 'Exclusive beat',
  writing: 'Songwriting',
  recording: 'Recording',
  mixing: 'Mixing',
  mastering: 'Mastering',
  feature: 'Feature',
  other: 'Other',
}

export const STAGE_LABELS: Record<JobStage, string> = {
  inquiry: 'Inquiry',
  quoted: 'Quote sent',
  booked: 'Booked',
  in_progress: 'In progress',
  delivered: 'Delivered',
  done: 'Done',
  lost: 'Didn’t go ahead',
}

export const STAGE_ORDER: JobStage[] = ['inquiry', 'quoted', 'booked', 'in_progress', 'delivered', 'done', 'lost']

/** "per song", used after a price. */
export const UNIT_LABELS: Record<RateUnit, { one: string; many: string }> = {
  song: { one: 'song', many: 'songs' },
  hour: { one: 'hour', many: 'hours' },
  session: { one: 'session', many: 'sessions' },
  verse: { one: 'verse', many: 'verses' },
  beat: { one: 'beat', many: 'beats' },
  job: { one: 'job', many: 'jobs' },
}

export const SOURCE_LABELS: Record<JobSource, string> = {
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  email: 'Email',
  phone: 'Phone call',
  referral: 'Referral',
  in_person: 'In person',
  website: 'Website',
  other: 'Other',
}

/** "Came in …" phrases, so brand names keep their capitals. */
export const SOURCE_PHRASES: Record<JobSource, string> = {
  whatsapp: 'by WhatsApp',
  instagram: 'on Instagram',
  email: 'by email',
  phone: 'by phone',
  referral: 'through a referral',
  in_person: 'in person',
  website: 'through your website',
  other: 'another way',
}

export const SESSION_KIND_LABELS: Record<SessionKind, string> = {
  recording: 'Recording',
  writing: 'Writing',
  production: 'Production',
  mixing: 'Mixing',
  mastering: 'Mastering',
  meeting: 'Meeting',
  other: 'Session',
}

export const SESSION_STATUS_LABELS: Record<SessionStatus, string> = {
  booked: 'Booked',
  done: 'Done',
  cancelled: 'Cancelled',
  no_show: 'No-show',
}

export const VERSION_KIND_LABELS: Record<VersionKind, string> = {
  mix: 'Mix',
  master: 'Master',
  stems: 'Stems',
  beat: 'Beat',
  rough: 'Rough',
  other: 'Files',
}

export const PAYMENT_KIND_LABELS: Record<PaymentKind, string> = {
  deposit: 'Deposit',
  payment: 'Payment',
  refund: 'Refund',
}

export const METHOD_LABELS: Record<PaymentMethod, string> = {
  bank_transfer: 'Bank transfer',
  cash: 'Cash',
  card: 'Card',
  paypal: 'PayPal',
  lynk: 'Lynk',
  wise: 'Wise',
  zelle: 'Zelle',
  cash_app: 'Cash App',
  other: 'Other',
}

/** "2 songs", "1.5 hours". */
export function quantityText(quantity: number, unit: RateUnit): string {
  const label = quantity === 1 ? UNIT_LABELS[unit].one : UNIT_LABELS[unit].many
  return `${Number.isInteger(quantity) ? quantity : quantity.toFixed(2).replace(/0$/, '')} ${label}`
}

/**
 * quantity x unit price in cents, rounded the way Postgres rounds numeric
 * (half away from zero). Integer maths, so 0.35 x 15001 can't drift.
 */
export function lineTotal(line: Pick<JobLine, 'quantity' | 'unit_price_cents'>): number {
  return roundHundredths(Math.round(line.quantity * 100) * line.unit_price_cents)
}

function lineFloor(line: Pick<JobLine, 'quantity' | 'floor_cents'>): number {
  return roundHundredths(Math.round(line.quantity * 100) * (line.floor_cents ?? 0))
}

function roundHundredths(value: number): number {
  const whole = Math.trunc(value / 100)
  const rest = value - whole * 100
  return rest >= 50 ? whole + 1 : whole
}

export interface Money {
  subtotal: number
  discount: number
  total: number
  floor: number
  linesBelowFloor: number
  deposit: number
  paid: number
  balance: number
  revisionsUsed: number
  versions: number
  signedOff: boolean
}

/** Same answers as the job_money view in the database. */
export function computeMoney(
  job: Pick<Job, 'discount_cents' | 'deposit_percent'>,
  lines: readonly Pick<JobLine, 'quantity' | 'unit_price_cents' | 'floor_cents'>[],
  payments: readonly Pick<JobPayment, 'kind' | 'amount_cents'>[],
  versions: readonly Pick<JobVersion, 'feedback' | 'approved_at'>[],
): Money {
  const subtotal = lines.reduce((sum, line) => sum + lineTotal(line), 0)
  const floor = lines.reduce((sum, line) => sum + lineFloor(line), 0)
  const total = Math.max(subtotal - job.discount_cents, 0)
  const paid = payments.reduce((sum, p) => sum + (p.kind === 'refund' ? -p.amount_cents : p.amount_cents), 0)
  return {
    subtotal,
    discount: Math.min(job.discount_cents, subtotal),
    total,
    floor,
    linesBelowFloor: lines.filter((l) => l.floor_cents !== null && l.unit_price_cents < l.floor_cents).length,
    deposit: roundHundredths(total * job.deposit_percent),
    paid,
    balance: total - paid,
    revisionsUsed: versions.filter((v) => v.feedback !== null).length,
    versions: versions.length,
    signedOff: versions.some((v) => v.approved_at !== null),
  }
}

/** Every row that belongs to one job, newest version first. */
export interface JobBundle {
  job: Job
  client: Client | undefined
  lines: JobLine[]
  sessions: JobSession[]
  versions: JobVersion[]
  payments: JobPayment[]
  money: Money
}

export function bundleJobs(data: StudioData): JobBundle[] {
  const by = <T extends { job_id: string }>(list: T[]) => {
    const map = new Map<string, T[]>()
    for (const item of list) map.set(item.job_id, [...(map.get(item.job_id) ?? []), item])
    return map
  }
  const lines = by(data.lines)
  const sessions = by(data.sessions)
  const versions = by(data.versions)
  const payments = by(data.payments)
  const clients = new Map(data.clients.map((c) => [c.id, c]))
  return data.jobs.map((job) => {
    const jobLines = (lines.get(job.id) ?? []).sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at))
    const jobVersions = (versions.get(job.id) ?? []).sort((a, b) => b.number - a.number)
    const jobPayments = (payments.get(job.id) ?? []).sort((a, b) => a.paid_on.localeCompare(b.paid_on))
    return {
      job,
      client: clients.get(job.client_id),
      lines: jobLines,
      sessions: (sessions.get(job.id) ?? []).sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
      versions: jobVersions,
      payments: jobPayments,
      money: computeMoney(job, jobLines, jobPayments, jobVersions),
    }
  })
}

export type StepTone = 'red' | 'amber' | 'green' | 'none'

export interface NextStep {
  text: string
  tone: StepTone
}

/** "4 Dec", or "4 Dec 2026" with the year. For date-only values (YYYY-MM-DD). */
export function formatDay(key: string, withYear = false): string {
  const [y, m, d] = key.split('-').map(Number)
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(withYear ? { year: 'numeric' as const } : {}),
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)))
}

const shortDate = (key: string) => formatDay(key)

/** The calendar day an instant falls on where you are: "2 Dec". */
export function formatInstantDay(iso: string, timeZone: string, withYear = false): string {
  return formatDay(dayKey(new Date(iso), timeZone), withYear)
}

/** "3 Dec, 2:15 pm" in the given zone. */
export function formatWhen(iso: string, timeZone: string): string {
  const at = new Date(iso)
  const day = new Intl.DateTimeFormat('en-GB', { timeZone, day: 'numeric', month: 'short' }).format(at)
  return `${day}, ${formatClock(at, timeZone)}`
}

/** "Today 3:00 pm", "Tomorrow 11:00 am", "Fri 12 Dec 2:00 pm". */
export function sessionWhen(iso: string, now: Date, timeZone: string): string {
  const at = new Date(iso)
  const key = dayKey(at, timeZone)
  const today = dayKey(now, timeZone)
  const clock = formatClock(at, timeZone)
  if (key === today) return `Today ${clock}`
  if (key === addDays(today, 1)) return `Tomorrow ${clock}`
  const day = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short' }).format(at)
  return `${day} ${clock}`
}

/** The one thing this job needs next, in plain words. */
export function nextStep(bundle: JobBundle, now: Date, timeZone: string): NextStep {
  const { job, money, versions, sessions } = bundle
  const today = dayKey(now, timeZone)
  const currency = job.currency
  const name = bundle.client?.name.split(/\s+/)[0] ?? 'the client'
  const latest = versions[0]
  const upcoming = sessions.find((s) => s.status === 'booked' && new Date(s.ends_at) > now)

  switch (job.stage) {
    case 'lost':
      return { text: job.lost_reason ? `Didn’t go ahead: ${job.lost_reason}` : 'Didn’t go ahead', tone: 'none' }
    case 'done':
      return money.balance > 0
        ? { text: `Closed with ${formatMoney(money.balance, currency)} unpaid`, tone: 'red' }
        : { text: 'Paid and closed', tone: 'green' }
    case 'inquiry':
      if (upcoming) return { text: `Session ${sessionWhen(upcoming.starts_at, now, timeZone)}`, tone: 'none' }
      return bundle.lines.length
        ? { text: 'Send the quote', tone: 'amber' }
        : { text: 'Price it from your rate card', tone: 'amber' }
    case 'quoted': {
      if (job.quote_valid_until && job.quote_valid_until < today) return { text: 'Quote expired', tone: 'red' }
      const sent = job.quote_sent_at ? daysBetween(dayKey(new Date(job.quote_sent_at), timeZone), today) : 0
      return {
        text: sent >= 3 ? `No answer from ${name} in ${sent} days` : `Waiting on ${name} to accept`,
        tone: sent >= 3 ? 'amber' : 'none',
      }
    }
    case 'booked':
    case 'in_progress': {
      if (money.deposit > 0 && money.paid < money.deposit) {
        return { text: `Waiting on the ${formatMoney(money.deposit - Math.max(money.paid, 0), currency)} deposit`, tone: 'amber' }
      }
      if (upcoming) return { text: `Session ${sessionWhen(upcoming.starts_at, now, timeZone)}`, tone: 'none' }
      if (job.due_on && job.due_on < today) return { text: `Was due ${shortDate(job.due_on)}`, tone: 'red' }
      if (job.due_on) return { text: `Due ${shortDate(job.due_on)}`, tone: job.due_on <= addDays(today, 1) ? 'amber' : 'none' }
      return { text: 'Deliver the first version', tone: 'none' }
    }
    case 'delivered': {
      if (latest && latest.feedback && !latest.approved_at) {
        return { text: latest.feedback_from === 'client' ? 'Changes requested' : 'Changes to make', tone: 'red' }
      }
      if (money.signedOff && money.balance > 0) {
        return { text: `Signed off: ${formatMoney(money.balance, currency)} to collect`, tone: 'amber' }
      }
      if (money.signedOff) return { text: 'Paid and signed off: close it', tone: 'green' }
      return { text: `Waiting on ${name}’s notes`, tone: 'none' }
    }
  }
}

/** Open jobs are everything not done or lost. */
export function isOpenJob(job: Pick<Job, 'stage'>): boolean {
  return job.stage !== 'done' && job.stage !== 'lost'
}

export function invoiceLabel(settings: Pick<StudioSettings, 'invoice_prefix'> | null, number: number): string {
  return `${settings?.invoice_prefix ?? 'INV-'}${String(number).padStart(4, '0')}`
}

export function clientLink(token: string, origin = window.location.origin, path = window.location.pathname): string {
  return `${origin}${path}#/c/${token}`
}

/** The text you paste into WhatsApp, a DM or an email. */
export function quoteMessage(input: {
  clientName: string
  studioName: string
  title: string
  currency: string
  lines: readonly Pick<JobLine, 'description' | 'quantity' | 'unit' | 'unit_price_cents'>[]
  money: Pick<Money, 'subtotal' | 'discount' | 'total' | 'deposit'>
  depositPercent: number
  revisionsIncluded: number
  validUntil: string | null
  link: string
}): string {
  const first = input.clientName.trim().split(/\s+/)[0] || 'there'
  const out: string[] = [`Hi ${first}, here’s your quote from ${input.studioName} for “${input.title}”:`, '']
  for (const line of input.lines) {
    const qty = line.quantity === 1 ? '' : ` (${quantityText(line.quantity, line.unit)})`
    out.push(`- ${line.description}${qty}: ${formatMoney(lineTotal(line), input.currency)}`)
  }
  if (input.money.discount > 0) out.push(`- Discount: -${formatMoney(input.money.discount, input.currency)}`)
  out.push(`Total: ${formatMoney(input.money.total, input.currency)}`)
  if (input.money.deposit > 0 && input.depositPercent < 100) {
    out.push(`Deposit to book (${input.depositPercent}%): ${formatMoney(input.money.deposit, input.currency)}`)
  }
  out.push('')
  const extras: string[] = []
  if (input.revisionsIncluded > 0) {
    extras.push(`${input.revisionsIncluded} revision round${input.revisionsIncluded === 1 ? '' : 's'} included.`)
  }
  if (input.validUntil) extras.push(`Quote valid until ${shortDate(input.validUntil)}.`)
  if (extras.length) out.push(extras.join(' '))
  out.push(`See it, accept it and follow the work here: ${input.link}`)
  return out.join('\n')
}

/** wa.me wants digits only, with the country code. */
export function whatsappLink(phone: string | null | undefined, text?: string): string | null {
  const digits = (phone ?? '').replace(/\D/g, '')
  if (digits.length < 7) return null
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`
}

export function instagramLink(handle: string | null | undefined): string | null {
  const clean = (handle ?? '').replace(/^@/, '').trim()
  return clean ? `https://www.instagram.com/${encodeURIComponent(clean)}/` : null
}

export interface AgendaItem {
  key: string
  jobId: string
  title: string
  detail: string
  tone: StepTone
  sortKey: string
}

/**
 * What the studio needs from you today: sessions today and tomorrow, then
 * every open job whose next step is red or amber.
 */
export function studioAgenda(bundles: readonly JobBundle[], now: Date, timeZone: string): AgendaItem[] {
  const today = dayKey(now, timeZone)
  const tomorrow = addDays(today, 1)
  const items: AgendaItem[] = []
  for (const bundle of bundles) {
    const who = bundle.client?.name ?? 'Client'
    for (const session of bundle.sessions) {
      if (session.status !== 'booked') continue
      const day = dayKey(new Date(session.starts_at), timeZone)
      if ((day === today && new Date(session.ends_at) > now) || day === tomorrow) {
        items.push({
          key: `session-${session.id}`,
          jobId: bundle.job.id,
          title: `${SESSION_KIND_LABELS[session.kind]} with ${who}`,
          detail: `${sessionWhen(session.starts_at, now, timeZone)}${session.place ? `, ${session.place}` : ''}`,
          tone: day === today ? 'amber' : 'none',
          sortKey: `0-${session.starts_at}`,
        })
      }
    }
    if (bundle.job.stage === 'lost') continue
    const step = nextStep(bundle, now, timeZone)
    if (step.tone === 'red' || step.tone === 'amber') {
      if (step.text.startsWith('Session ')) continue
      items.push({
        key: `job-${bundle.job.id}`,
        jobId: bundle.job.id,
        title: `${who}: ${bundle.job.title}`,
        detail: step.text,
        tone: step.tone,
        sortKey: `${step.tone === 'red' ? 1 : 2}-${bundle.job.updated_at}`,
      })
    }
  }
  return items.sort((a, b) => a.sortKey.localeCompare(b.sortKey))
}

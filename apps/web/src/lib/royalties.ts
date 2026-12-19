// Phase 6, money: row shapes and the small rules the Money screens share.
// The database (supabase/migrations/20261218000001_money.sql) works out every
// figure on a statement; these helpers only read, label and check input.

export type LedgerKind = 'expense' | 'advance' | 'income' | 'payout' | 'reversal'
export type LedgerCategory =
  | 'recording'
  | 'mixing'
  | 'video'
  | 'artwork'
  | 'marketing'
  | 'ads'
  | 'travel'
  | 'distribution'
  | 'legal'
  | 'advance'
  | 'royalties'
  | 'show'
  | 'merch'
  | 'other'
export type DealFrequency = 'monthly' | 'quarterly' | 'semiannual'
export type StatementStatus = 'draft' | 'approved' | 'void'
export type ClaimMethod = 'paypal' | 'wipay' | 'card' | 'bank_transfer' | 'lynk' | 'other'

export interface ArtistDeal {
  id: string
  org_id: string
  artist_id: string
  royalty_percent: number
  frequency: DealFrequency
  starts_on: string | null
  notes: string | null
}

export interface LedgerEntry {
  id: string
  org_id: string
  artist_id: string | null
  kind: LedgerKind
  category: LedgerCategory
  description: string
  occurred_on: string
  currency: string
  amount_minor: number
  fx_rate: number | null
  fx_date: string | null
  fx_source: string | null
  base_minor: number
  recoupable: boolean
  statement_id: string | null
  reverses: string | null
  reference: string | null
  created_at: string
}

export interface StatementLine {
  title: string
  isrc: string | null
  units: number
  revenue: number
}

export interface StatementCost {
  id: string
  on: string
  description: string
  category: LedgerCategory
  currency: string
  amount_minor: number
  base_minor: number
}

export interface RoyaltyStatement {
  id: string
  org_id: string
  artist_id: string
  number: number | null
  status: StatementStatus
  period_start: string
  period_end: string
  currency: string
  fx_rate: number
  fx_source: string | null
  royalty_percent: number
  earnings_usd: number
  earnings_minor: number
  artist_share_minor: number
  opening_unrecouped_minor: number
  recouped_minor: number
  closing_unrecouped_minor: number
  payable_minor: number
  lines: StatementLine[]
  costs: StatementCost[]
  note: string | null
  created_at: string
  approved_at: string | null
  voided_at: string | null
  void_reason: string | null
}

export interface ArtistBalance {
  artist_id: string
  unrecouped_minor: number
  owed_minor: number
  paid_minor: number
}

export interface PaymentClaim {
  id: string
  org_id: string
  job_id: string
  amount_cents: number
  method: ClaimMethod
  reference: string | null
  payer_name: string
  status: 'pending' | 'confirmed' | 'rejected'
  reason: string | null
  created_at: string
  decided_at: string | null
}

export const DEAL_COLUMNS = 'id, org_id, artist_id, royalty_percent, frequency, starts_on, notes'
export const LEDGER_COLUMNS =
  'id, org_id, artist_id, kind, category, description, occurred_on, currency, amount_minor, fx_rate, fx_date, fx_source, base_minor, recoupable, statement_id, reverses, reference, created_at'
export const STATEMENT_COLUMNS =
  'id, org_id, artist_id, number, status, period_start, period_end, currency, fx_rate, fx_source, royalty_percent, earnings_usd, earnings_minor, artist_share_minor, opening_unrecouped_minor, recouped_minor, closing_unrecouped_minor, payable_minor, lines, costs, note, created_at, approved_at, voided_at, void_reason'
export const CLAIM_COLUMNS = 'id, org_id, job_id, amount_cents, method, reference, payer_name, status, reason, created_at, decided_at'

export const KIND_LABELS: Record<LedgerKind, string> = {
  expense: 'Expense',
  advance: 'Advance',
  income: 'Income',
  payout: 'Royalty payout',
  reversal: 'Reversal',
}

export const CATEGORY_LABELS: Record<LedgerCategory, string> = {
  recording: 'Recording',
  mixing: 'Mixing and mastering',
  video: 'Video',
  artwork: 'Artwork',
  marketing: 'Marketing',
  ads: 'Ads',
  travel: 'Travel',
  distribution: 'Distribution',
  legal: 'Legal',
  advance: 'Advance',
  royalties: 'Royalties',
  show: 'Shows',
  merch: 'Merch',
  other: 'Other',
}

export const FREQUENCY_LABELS: Record<DealFrequency, string> = {
  monthly: 'Every month',
  quarterly: 'Every quarter',
  semiannual: 'Every six months',
}

export const CLAIM_METHOD_LABELS: Record<ClaimMethod, string> = {
  paypal: 'PayPal',
  wipay: 'WiPay',
  card: 'Card',
  bank_transfer: 'Bank transfer',
  lynk: 'Lynk',
  other: 'Other',
}

/** "S-0007", or "Draft" before it's approved. */
export function statementLabel(statement: Pick<RoyaltyStatement, 'number'>): string {
  return statement.number ? `S-${String(statement.number).padStart(4, '0')}` : 'Draft'
}

/** "2026-03" -> "Mar 2026". Accepts "2026-03" or "2026-03-01". */
export function monthName(key: string): string {
  const [y, m] = key.split('-').map(Number)
  return new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, 1)),
  )
}

/** "Jan to Mar 2026", "Mar 2026", "Nov 2025 to Jan 2026". */
export function periodLabel(start: string, end: string): string {
  const a = monthName(start)
  const b = monthName(end)
  if (a === b) return a
  const [ay] = start.split('-')
  const [by] = end.split('-')
  if (ay === by) return `${a.split(' ')[0]} to ${b}`
  return `${a} to ${b}`
}

/** "2026-03" -> "2026-03-01", or null for anything that isn't a month. */
export function monthStart(value: string): string | null {
  const match = /^(\d{4})-(\d{2})/.exec(value.trim())
  if (!match) return null
  const month = Number(match[2])
  if (month < 1 || month > 12) return null
  return `${match[1]}-${match[2]}-01`
}

function addMonths(key: string, months: number): string {
  const [y, m] = key.split('-').map(Number)
  const total = (y ?? 1970) * 12 + ((m ?? 1) - 1) + months
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`
}

const SPAN: Record<DealFrequency, number> = { monthly: 1, quarterly: 3, semiannual: 6 }

/**
 * The next period to put on a statement: straight after the last one, or the
 * most recent whole period before `today` when there's none yet. Quarters and
 * halves line up with the calendar (Jan, Apr, Jul, Oct / Jan, Jul).
 */
export function suggestPeriod(
  frequency: DealFrequency,
  today: string,
  lastEnd: string | null,
): { from: string; to: string } {
  const span = SPAN[frequency]
  if (lastEnd) {
    const from = addMonths(lastEnd.slice(0, 7), 1)
    return { from, to: addMonths(from, span - 1) }
  }
  const [y, m] = today.split('-').map(Number)
  const monthIndex = (m ?? 1) - 1
  const startOfCurrent = monthIndex - (monthIndex % span)
  const from = addMonths(`${y}-${String(startOfCurrent + 1).padStart(2, '0')}`, -span)
  return { from, to: addMonths(from, span - 1) }
}

/** Reads an exchange rate: "158.4", "0.0063". Null when it isn't a positive number. */
export function parseRate(text: string): number | null {
  const trimmed = text.trim().replace(/,/g, '')
  if (!/^\d*\.?\d+$/.test(trimmed)) return null
  const rate = Number(trimmed)
  return Number.isFinite(rate) && rate > 0 && rate < 1e9 ? rate : null
}

/** Reads a royalty share: "18", "18.5". Null outside 0 to 100 or past two decimals. */
export function parsePercent(text: string): number | null {
  const trimmed = text.trim().replace(/%$/, '').trim()
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(trimmed)) return null
  const value = Number(trimmed)
  return value >= 0 && value <= 100 ? value : null
}

/** Ids of entries that a reversal has cancelled. */
export function reversedIds(entries: Pick<LedgerEntry, 'reverses'>[]): Set<string> {
  return new Set(entries.map((e) => e.reverses).filter((id): id is string => Boolean(id)))
}

/** Money in for the label (+) or out (-), in the base currency, ignoring cancelled pairs. */
export function ledgerNet(entries: LedgerEntry[]): number {
  const gone = reversedIds(entries)
  let net = 0
  for (const entry of entries) {
    if (entry.kind === 'reversal' || gone.has(entry.id)) continue
    net += entry.kind === 'income' ? entry.base_minor : -entry.base_minor
  }
  return net
}

/** How much of an approved statement is still to pay, from its payout rows. */
export function owedOnStatement(statement: Pick<RoyaltyStatement, 'id' | 'payable_minor' | 'status'>, entries: LedgerEntry[]): number {
  if (statement.status !== 'approved') return 0
  const gone = reversedIds(entries)
  const paid = entries
    .filter((e) => e.kind === 'payout' && e.statement_id === statement.id && !gone.has(e.id))
    .reduce((sum, e) => sum + e.amount_minor, 0)
  return Math.max(statement.payable_minor - paid, 0)
}

/**
 * A PayPal.me link for the amount due: https://paypal.me/handle/150USD.
 * Null when the handle isn't a valid PayPal.me name.
 */
export function paypalMeLink(handle: string | null | undefined, cents: number, currency: string): string | null {
  const name = handle?.trim()
  if (!name || !/^[A-Za-z0-9]{1,20}$/.test(name)) return null
  const base = `https://paypal.me/${name}`
  if (cents <= 0) return base
  const amount = Number.isInteger(cents / 100) ? String(cents / 100) : (cents / 100).toFixed(2)
  return `${base}/${amount}${currency.toUpperCase()}`
}

/** True for an https link the studio may show clients (matches the database check). */
export function isPayLink(link: string): boolean {
  const trimmed = link.trim()
  return /^https:\/\/\S+$/.test(trimmed) && trimmed.length <= 500
}

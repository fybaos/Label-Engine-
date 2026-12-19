// Phase 7, bookings and touring: row shapes, labels and the checks a show
// page raises. The database (20261219000001_bookings.sql) enforces each stage
// move; these warnings only show what's coming before it blocks.

export type ShowStage = 'inquiry' | 'offered' | 'confirmed' | 'advanced' | 'played' | 'settled' | 'cancelled'
export type ShowPaymentKind = 'deposit' | 'balance' | 'bonus' | 'refund'
export type ShowPaymentMethod = 'bank_transfer' | 'cash' | 'card' | 'paypal' | 'wipay' | 'lynk' | 'wise' | 'zelle' | 'other'
export type TravellerRole = 'artist' | 'dj' | 'band' | 'manager' | 'crew' | 'security' | 'other'
export type CostCategory = 'flights' | 'hotel' | 'ground' | 'visa' | 'production' | 'band' | 'other'
export type CostPaidBy = 'label' | 'artist' | 'promoter'

export interface Show {
  id: string
  org_id: string
  artist_id: string
  title: string
  stage: ShowStage
  promoter_name: string | null
  promoter_contact: string | null
  venue: string | null
  city: string | null
  country: string | null
  show_date: string
  set_time: string | null
  currency: string
  fee_cents: number
  bonus_cents: number
  deposit_percent: number
  commission_percent: number
  per_diem_cents: number
  per_diem_days: number
  load_in: string | null
  soundcheck: string | null
  set_length_minutes: number | null
  day_contact: string | null
  hotel: string | null
  ground_transport: string | null
  hospitality: string | null
  tech_notes: string | null
  notes: string | null
  advanced_at: string | null
  played_at: string | null
  settled_at: string | null
  cancelled_at: string | null
  cancel_reason: string | null
  created_at: string
}

export interface ShowMoney {
  show_id: string
  currency: string
  gross_cents: number
  deposit_cents: number
  paid_cents: number
  balance_cents: number
  commission_cents: number
  costs_cents: number
  per_diems_cents: number
  net_cents: number
}

export interface ShowPayment {
  id: string
  show_id: string
  kind: ShowPaymentKind
  amount_cents: number
  method: ShowPaymentMethod
  reference: string | null
  paid_on: string
}

export interface Traveller {
  id: string
  show_id: string
  name: string
  role: TravellerRole
  passport_country: string | null
  passport_expires_on: string | null
  per_diem: boolean
  notes: string | null
}

export interface ShowCost {
  id: string
  show_id: string
  category: CostCategory
  description: string
  amount_cents: number
  paid_by: CostPaidBy
}

export const SHOW_COLUMNS =
  'id, org_id, artist_id, title, stage, promoter_name, promoter_contact, venue, city, country, show_date, set_time, currency, fee_cents, bonus_cents, deposit_percent, commission_percent, per_diem_cents, per_diem_days, load_in, soundcheck, set_length_minutes, day_contact, hotel, ground_transport, hospitality, tech_notes, notes, advanced_at, played_at, settled_at, cancelled_at, cancel_reason, created_at'
export const SHOW_MONEY_COLUMNS =
  'show_id, currency, gross_cents, deposit_cents, paid_cents, balance_cents, commission_cents, costs_cents, per_diems_cents, net_cents'
export const SHOW_PAYMENT_COLUMNS = 'id, show_id, kind, amount_cents, method, reference, paid_on'
export const TRAVELLER_COLUMNS = 'id, show_id, name, role, passport_country, passport_expires_on, per_diem, notes'
export const COST_COLUMNS = 'id, show_id, category, description, amount_cents, paid_by'

export const STAGES: Exclude<ShowStage, 'cancelled'>[] = ['inquiry', 'offered', 'confirmed', 'advanced', 'played', 'settled']

export const STAGE_LABELS: Record<ShowStage, string> = {
  inquiry: 'Inquiry',
  offered: 'Offer out',
  confirmed: 'Confirmed',
  advanced: 'Advanced',
  played: 'Played',
  settled: 'Settled',
  cancelled: 'Cancelled',
}

/** The button that moves a show on from each stage. */
export const NEXT_ACTION: Partial<Record<ShowStage, string>> = {
  inquiry: 'Send offer',
  offered: 'Confirm',
  confirmed: 'Mark advanced',
  advanced: 'Mark played',
  played: 'Settle',
}

export const PAYMENT_KIND_LABELS: Record<ShowPaymentKind, string> = {
  deposit: 'Deposit',
  balance: 'Balance',
  bonus: 'Bonus',
  refund: 'Refund',
}

export const SHOW_METHOD_LABELS: Record<ShowPaymentMethod, string> = {
  bank_transfer: 'Bank transfer',
  cash: 'Cash',
  card: 'Card',
  paypal: 'PayPal',
  wipay: 'WiPay',
  lynk: 'Lynk',
  wise: 'Wise',
  zelle: 'Zelle',
  other: 'Other',
}

export const TRAVELLER_ROLE_LABELS: Record<TravellerRole, string> = {
  artist: 'Artist',
  dj: 'DJ',
  band: 'Band',
  manager: 'Manager',
  crew: 'Crew',
  security: 'Security',
  other: 'Other',
}

export const COST_LABELS: Record<CostCategory, string> = {
  flights: 'Flights',
  hotel: 'Hotel',
  ground: 'Ground',
  visa: 'Visas',
  production: 'Production',
  band: 'Band',
  other: 'Other',
}

export const PAID_BY_LABELS: Record<CostPaidBy, string> = {
  label: 'Label',
  artist: 'Artist',
  promoter: 'Promoter',
}

function addMonths(key: string, months: number): string {
  const [y, m, d] = key.split('-').map(Number)
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1 + months, d ?? 1))
  return date.toISOString().slice(0, 10)
}

export type WarningTone = 'red' | 'amber'

export interface ShowWarning {
  tone: WarningTone
  text: string
}

/**
 * What needs doing on a show, most urgent first. Many countries refuse entry
 * on a passport with under six months left, so that counts too.
 */
export function showWarnings(
  show: Show,
  money: ShowMoney | undefined,
  travellers: Traveller[],
  today: string,
  homeCountry: string | null,
): ShowWarning[] {
  if (show.stage === 'cancelled' || show.stage === 'settled') return []
  const out: ShowWarning[] = []
  const abroad = Boolean(show.country && homeCountry && show.country !== homeCountry)
  const sixMonths = addMonths(show.show_date, 6)
  for (const t of travellers) {
    if (!t.passport_expires_on) {
      if (abroad && t.role !== 'other') out.push({ tone: 'amber', text: `${t.name}: add passport expiry` })
    } else if (t.passport_expires_on <= show.show_date) {
      out.push({ tone: 'red', text: `${t.name}: passport expires before the show` })
    } else if (abroad && t.passport_expires_on < sixMonths) {
      out.push({ tone: 'amber', text: `${t.name}: passport has under 6 months left` })
    }
  }
  if (money && show.stage !== 'inquiry' && show.stage !== 'offered' && money.paid_cents < money.deposit_cents) {
    out.push({ tone: show.show_date <= addDaysKey(today, 21) ? 'red' : 'amber', text: 'Deposit not in' })
  }
  if (show.stage === 'confirmed' && show.show_date <= addDaysKey(today, 14)) {
    out.push({ tone: 'red', text: 'Advance this show' })
  }
  if (money && show.stage === 'played' && money.balance_cents > 0) {
    out.push({ tone: 'red', text: 'Balance owed' })
  }
  if (show.stage !== 'played' && show.stage !== 'advanced' && show.show_date < today) {
    out.push({ tone: 'amber', text: 'Date has passed' })
  }
  return out.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === 'red' ? -1 : 1))
}

function addDaysKey(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + days)).toISOString().slice(0, 10)
}

/** "Electric Ballroom, London" or the city alone. */
export function placeLine(show: Pick<Show, 'venue' | 'city' | 'country'>): string {
  return [show.venue, show.city].filter(Boolean).join(', ') || show.country || ''
}

/** Upcoming first by date, then past ones newest first. */
export function sortShows(shows: Show[], today: string): { upcoming: Show[]; past: Show[] } {
  const live = shows.filter((s) => s.stage !== 'cancelled')
  const upcoming = live.filter((s) => s.show_date >= today && s.stage !== 'settled').sort((a, b) => a.show_date.localeCompare(b.show_date))
  const past = shows
    .filter((s) => !upcoming.includes(s))
    .sort((a, b) => b.show_date.localeCompare(a.show_date))
  return { upcoming, past }
}

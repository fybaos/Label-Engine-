import { describe, expect, it } from 'vitest'
import { placeLine, showWarnings, sortShows, type Show, type ShowMoney, type Traveller } from './bookings'

function show(partial: Partial<Show> = {}): Show {
  return {
    id: 's',
    org_id: 'o',
    artist_id: 'a',
    title: 'Gig',
    stage: 'confirmed',
    promoter_name: null,
    promoter_contact: null,
    venue: 'Electric Ballroom',
    city: 'London',
    country: 'GB',
    show_date: '2027-03-01',
    set_time: null,
    currency: 'GBP',
    fee_cents: 400000,
    bonus_cents: 0,
    deposit_percent: 50,
    commission_percent: 0,
    per_diem_cents: 0,
    per_diem_days: 1,
    load_in: null,
    soundcheck: null,
    set_length_minutes: null,
    day_contact: null,
    hotel: null,
    ground_transport: null,
    hospitality: null,
    tech_notes: null,
    notes: null,
    advanced_at: null,
    played_at: null,
    settled_at: null,
    cancelled_at: null,
    cancel_reason: null,
    created_at: '2026-12-01T00:00:00Z',
    ...partial,
  }
}

const money = (partial: Partial<ShowMoney> = {}): ShowMoney => ({
  show_id: 's',
  currency: 'GBP',
  gross_cents: 400000,
  deposit_cents: 200000,
  paid_cents: 200000,
  balance_cents: 200000,
  commission_cents: 0,
  costs_cents: 0,
  per_diems_cents: 0,
  net_cents: 400000,
  ...partial,
})

const traveller = (partial: Partial<Traveller>): Traveller => ({
  id: 't',
  show_id: 's',
  name: 'DJ Selecta',
  role: 'dj',
  passport_country: 'JM',
  passport_expires_on: '2030-01-01',
  per_diem: true,
  notes: null,
  ...partial,
})

describe('showWarnings', () => {
  it('flags passports that run out before, or within six months of, a show abroad', () => {
    const w = showWarnings(show(), money(), [traveller({ passport_expires_on: '2027-02-01' }), traveller({ name: 'B', passport_expires_on: '2027-06-01' })], '2026-12-19', 'JM')
    expect(w.map((x) => x.text)).toEqual(['DJ Selecta: passport expires before the show', 'B: passport has under 6 months left'])
  })

  it('asks for passport expiry only when travelling abroad', () => {
    expect(showWarnings(show(), money(), [traveller({ passport_expires_on: null })], '2026-12-19', 'JM')[0]?.text).toBe('DJ Selecta: add passport expiry')
    expect(showWarnings(show({ country: 'JM' }), money(), [traveller({ passport_expires_on: null })], '2026-12-19', 'JM')).toEqual([])
  })

  it('chases the deposit, advancing and the balance', () => {
    expect(showWarnings(show(), money({ paid_cents: 0 }), [], '2026-12-19', 'JM')).toEqual([{ tone: 'amber', text: 'Deposit not in' }])
    expect(showWarnings(show({ show_date: '2026-12-28' }), money(), [], '2026-12-19', 'JM')).toEqual([{ tone: 'red', text: 'Advance this show' }])
    expect(showWarnings(show({ stage: 'played', show_date: '2026-12-01' }), money(), [], '2026-12-19', 'JM')).toEqual([{ tone: 'red', text: 'Balance owed' }])
  })

  it('stays quiet once a show is settled or cancelled', () => {
    expect(showWarnings(show({ stage: 'settled' }), money({ paid_cents: 0 }), [traveller({ passport_expires_on: '2020-01-01' })], '2026-12-19', 'JM')).toEqual([])
  })
})

describe('lists', () => {
  it('puts upcoming shows first by date and the rest after, newest first', () => {
    const { upcoming, past } = sortShows(
      [
        show({ id: 'b', show_date: '2027-02-01' }),
        show({ id: 'a', show_date: '2027-01-01' }),
        show({ id: 'old', show_date: '2026-10-01', stage: 'settled' }),
        show({ id: 'x', show_date: '2027-05-01', stage: 'cancelled' }),
      ],
      '2026-12-19',
    )
    expect(upcoming.map((s) => s.id)).toEqual(['a', 'b'])
    expect(past.map((s) => s.id)).toEqual(['x', 'old'])
  })

  it('names the place', () => {
    expect(placeLine({ venue: 'Ballroom', city: 'London', country: 'GB' })).toBe('Ballroom, London')
    expect(placeLine({ venue: null, city: null, country: 'GB' })).toBe('GB')
  })
})

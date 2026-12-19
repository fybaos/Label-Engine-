import { describe, expect, it } from 'vitest'
import {
  bundleJobs,
  computeMoney,
  lineTotal,
  nextStep,
  quoteMessage,
  studioAgenda,
  whatsappLink,
  instagramLink,
  type Job,
  type JobLine,
  type JobPayment,
  type JobVersion,
  type StudioData,
} from './studio'

const NOW = new Date('2026-12-03T15:00:00Z') // 10:00 in Jamaica
const TZ = 'America/Jamaica'

function job(overrides: Partial<Job> = {}): Job {
  return {
    id: 'job1',
    org_id: 'org',
    client_id: 'c1',
    artist_id: null,
    title: 'Mix and master: Bad Fi Real',
    source: 'whatsapp',
    request: null,
    stage: 'inquiry',
    currency: 'USD',
    discount_cents: 0,
    deposit_percent: 50,
    revisions_included: 2,
    due_on: null,
    quote_valid_until: null,
    quote_sent_at: null,
    accepted_at: null,
    accepted_name: null,
    invoice_number: null,
    invoiced_on: null,
    unlock_files: false,
    closed_at: null,
    lost_reason: null,
    notes: null,
    client_token: 't',
    preview_key: 'k',
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...overrides,
  }
}

function line(overrides: Partial<JobLine> = {}): JobLine {
  return {
    id: crypto.randomUUID(),
    org_id: 'org',
    job_id: 'job1',
    position: 0,
    service: 'mixing',
    description: 'Mix',
    quantity: 1,
    unit: 'song',
    unit_price_cents: 15000,
    floor_cents: 10000,
    rate_id: null,
    created_at: '2026-12-01T00:00:00Z',
    ...overrides,
  }
}

function version(overrides: Partial<JobVersion> = {}): JobVersion {
  return {
    id: crypto.randomUUID(),
    org_id: 'org',
    job_id: 'job1',
    number: 1,
    title: 'Mix v1',
    kind: 'mix',
    note: null,
    preview_path: null,
    preview_seconds: null,
    full_url: null,
    feedback: null,
    feedback_at: null,
    feedback_from: null,
    approved_at: null,
    created_at: '2026-12-02T00:00:00Z',
    ...overrides,
  }
}

function payment(overrides: Partial<JobPayment> = {}): JobPayment {
  return {
    id: crypto.randomUUID(),
    org_id: 'org',
    job_id: 'job1',
    kind: 'payment',
    amount_cents: 1000,
    method: 'cash',
    reference: null,
    paid_on: '2026-12-02',
    note: null,
    created_at: '2026-12-02T00:00:00Z',
    ...overrides,
  }
}

function data(parts: Partial<StudioData>): StudioData {
  return {
    settings: null,
    rates: [],
    clients: [{ id: 'c1', org_id: 'org', name: 'Ricky Bless', email: null, phone: null, instagram: null, country: null, notes: null, created_at: '' }],
    jobs: [job()],
    lines: [],
    sessions: [],
    versions: [],
    payments: [],
    beats: [],
    licences: [],
    claims: [],
    ...parts,
  }
}

describe('money', () => {
  it('matches the database example: mix + master with a discount', () => {
    const money = computeMoney(
      { discount_cents: 2000, deposit_percent: 50 },
      [line(), line({ service: 'mastering', unit_price_cents: 5000, floor_cents: 4000 })],
      [payment({ kind: 'deposit', amount_cents: 9000 })],
      [],
    )
    expect(money).toMatchObject({ subtotal: 20000, total: 18000, floor: 14000, deposit: 9000, paid: 9000, balance: 9000 })
  })

  it('rounds half-cents like Postgres does', () => {
    expect(lineTotal({ quantity: 0.5, unit_price_cents: 333 })).toBe(167)
    expect(lineTotal({ quantity: 0.35, unit_price_cents: 15001 })).toBe(5250)
    expect(lineTotal({ quantity: 1.5, unit_price_cents: 15000 })).toBe(22500)
  })

  it('treats refunds as money going back out', () => {
    const money = computeMoney({ discount_cents: 0, deposit_percent: 0 }, [line()], [payment({ amount_cents: 15000 }), payment({ kind: 'refund', amount_cents: 1000 })], [])
    expect(money.balance).toBe(1000)
  })

  it('never lets a discount push the total below zero', () => {
    const money = computeMoney({ discount_cents: 99999, deposit_percent: 50 }, [line()], [], [])
    expect(money.total).toBe(0)
    expect(money.discount).toBe(15000)
  })

  it('flags lines priced under their floor', () => {
    const money = computeMoney({ discount_cents: 0, deposit_percent: 50 }, [line({ unit_price_cents: 8000 })], [], [])
    expect(money.linesBelowFloor).toBe(1)
    expect(money.total < money.floor).toBe(true)
  })
})

describe('next step', () => {
  it('walks a job from inquiry to closed', () => {
    const step = (parts: Partial<StudioData>) => nextStep(bundleJobs(data(parts))[0]!, NOW, TZ)

    expect(step({}).text).toBe('Price it from your rate card')
    expect(step({ lines: [line()] }).text).toBe('Send the quote')
    expect(step({ jobs: [job({ stage: 'quoted', quote_sent_at: '2026-12-03T12:00:00Z' })], lines: [line()] }).text).toBe(
      'Waiting on Ricky to accept',
    )
    expect(step({ jobs: [job({ stage: 'quoted', quote_sent_at: '2026-11-28T12:00:00Z' })], lines: [line()] })).toEqual({
      text: 'No answer from Ricky in 5 days',
      tone: 'amber',
    })
    expect(step({ jobs: [job({ stage: 'quoted', quote_valid_until: '2026-12-01' })], lines: [line()] }).tone).toBe('red')
    expect(step({ jobs: [job({ stage: 'booked' })], lines: [line()] }).text).toBe('Waiting on the $75 deposit')
    expect(
      step({ jobs: [job({ stage: 'booked', due_on: '2026-12-04' })], lines: [line()], payments: [payment({ amount_cents: 7500 })] }),
    ).toEqual({ text: 'Due 4 Dec', tone: 'amber' })
    expect(
      step({
        jobs: [job({ stage: 'delivered' })],
        lines: [line()],
        payments: [payment({ amount_cents: 7500 })],
        versions: [version({ feedback: 'More bass', feedback_from: 'client' })],
      }),
    ).toEqual({ text: 'Changes requested', tone: 'red' })
    expect(
      step({
        jobs: [job({ stage: 'delivered' })],
        lines: [line()],
        payments: [payment({ amount_cents: 7500 })],
        versions: [version({ approved_at: '2026-12-03T00:00:00Z' })],
      }).text,
    ).toBe('Signed off: $75 to collect')
    expect(step({ jobs: [job({ stage: 'done' })], lines: [line()], payments: [payment({ amount_cents: 15000 })] })).toEqual({
      text: 'Paid and closed',
      tone: 'green',
    })
  })

  it('shows the next session when one is booked', () => {
    const bundle = bundleJobs(
      data({
        jobs: [job({ stage: 'booked' })],
        sessions: [
          {
            id: 's1',
            org_id: 'org',
            job_id: 'job1',
            kind: 'recording',
            starts_at: '2026-12-04T19:00:00Z',
            ends_at: '2026-12-04T22:00:00Z',
            place: 'Studio A',
            status: 'booked',
            notes: null,
          },
        ],
      }),
    )[0]!
    expect(nextStep(bundle, NOW, TZ).text).toBe('Session Tomorrow 2:00 pm')
    const agenda = studioAgenda([bundle], NOW, TZ)
    expect(agenda[0]).toMatchObject({ title: 'Recording with Ricky Bless', detail: 'Tomorrow 2:00 pm, Studio A' })
  })
})

describe('quote message', () => {
  it('reads like a person wrote it', () => {
    const text = quoteMessage({
      clientName: 'Ricky Bless',
      studioName: 'Fyba Glass Music',
      title: 'Bad Fi Real',
      currency: 'USD',
      lines: [line({ description: 'Mix' }), line({ description: 'Recording', quantity: 3, unit: 'hour', unit_price_cents: 4000 })],
      money: { subtotal: 27000, discount: 2000, total: 25000, deposit: 12500 },
      depositPercent: 50,
      revisionsIncluded: 2,
      validUntil: '2026-12-17',
      link: 'https://fyba.example/#/c/abc',
    })
    expect(text).toBe(
      [
        'Hi Ricky, here’s your quote from Fyba Glass Music for “Bad Fi Real”:',
        '',
        '- Mix: $150',
        '- Recording (3 hours): $120',
        '- Discount: -$20',
        'Total: $250',
        'Deposit to book (50%): $125',
        '',
        '2 revision rounds included. Quote valid until 17 Dec.',
        'See it, accept it and follow the work here: https://fyba.example/#/c/abc',
      ].join('\n'),
    )
  })
})

describe('contact links', () => {
  it('builds WhatsApp and Instagram links', () => {
    expect(whatsappLink('+1 (876) 555-0100')).toBe('https://wa.me/18765550100')
    expect(whatsappLink('12')).toBeNull()
    expect(instagramLink('@rickybless')).toBe('https://www.instagram.com/rickybless/')
    expect(instagramLink('')).toBeNull()
  })
})

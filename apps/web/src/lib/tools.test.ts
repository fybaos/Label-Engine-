import { describe, expect, it } from 'vitest'
import { playsFor, recoupment, showBudget, splitAmount, streamEarnings } from './calculators'
import { buildPlan, offsetLabel } from './contentPlan'
import { TEMPLATES, templateById, templateFileName, val } from './templates'

describe('templates', () => {
  it('every template renders with nothing filled, leaving blanks to fill by hand', () => {
    for (const t of TEMPLATES) {
      const text = t.render({})
      expect(text.length).toBeGreaterThan(100)
      expect(text).toContain('________')
      expect(text).not.toContain('undefined')
    }
  })
  it('fills in values', () => {
    const t = templateById('producer')!
    const text = t.render({ producer: 'Fyba', artist: 'Kemora', song: 'Island Fever', fee: 'US$500' })
    expect(text).toContain('Fyba ("Producer")')
    expect(text).toContain('"Island Fever"')
    expect(text).toContain('US$500')
    expect(val({ a: '  ' }, 'a')).toBe('________')
  })
  it('makes safe file names', () => {
    expect(templateFileName(templateById('producer')!, { song: 'Island Fever / Dub' })).toBe('producer-agreement-island-fever-dub.txt')
    expect(templateFileName(templateById('invoice')!, {})).toBe('simple-invoice.txt')
  })
})

describe('calculators', () => {
  it('works out streaming earnings after the distributor', () => {
    const r = streamEarnings([{ id: 'spotify', plays: 100_000, perPlay: 0.003 }], 15)
    expect(r.gross).toBeCloseTo(300)
    expect(r.net).toBeCloseTo(255)
    expect(playsFor(255, [{ id: 'spotify', plays: 100_000, perPlay: 0.003 }], 15)).toBe(100_000)
    expect(playsFor(100, [{ id: 'x', plays: 0, perPlay: 0 }], 0)).toBeNull()
  })
  it('splits to the cent and flags shares that don’t make 100', () => {
    const r = splitAmount(100, [
      { name: 'A', percent: 33.33 },
      { name: 'B', percent: 33.33 },
      { name: 'C', percent: 33.34 },
    ])
    expect(r.parts.reduce((s, p) => s + p, 0)).toBeCloseTo(100)
    expect(r.balanced).toBe(true)
    expect(splitAmount(100, [{ name: 'A', percent: 60 }]).balanced).toBe(false)
  })
  it('works out advance payback', () => {
    const r = recoupment({ advance: 5000, costs: 2000, royaltyPercent: 20, incomePerPlay: 0.004, monthlyPlays: 100_000 })
    expect(r.owed).toBe(7000)
    expect(r.plays).toBe(8_750_000)
    expect(r.months).toBe(88)
  })
  it('works out a show budget', () => {
    const r = showBudget({ fee: 3000, people: 3, nights: 2, flights: 450, hotelPerNight: 120, perDiem: 40, band: 600, other: 100, commissionPercent: 10 })
    expect(r.travel).toBe(1350)
    expect(r.hotel).toBe(480)
    expect(r.food).toBe(240)
    expect(r.commission).toBe(300)
    expect(r.left).toBe(3000 - (1350 + 480 + 240 + 600 + 100 + 300))
  })
})

describe('content plan', () => {
  const base = { title: 'Island Fever', artist: 'Kemora', releaseDate: '2027-01-20', platforms: ['tiktok', 'instagram'] as const }
  it('spans two weeks either side of release, in order, on the label’s platforms only', () => {
    const plan = buildPlan({ ...base, platforms: [...base.platforms], pace: 'steady' })
    expect(plan[0]!.day).toBe('2027-01-06')
    expect(plan.at(-1)!.day).toBe('2027-02-03')
    expect(plan.every((p) => p.platform === 'tiktok' || p.platform === 'instagram')).toBe(true)
    expect(plan.some((p) => p.offset === 0 && p.caption.includes('out now'))).toBe(true)
  })
  it('scales with the pace', () => {
    const light = buildPlan({ ...base, platforms: [...base.platforms], pace: 'light' }).length
    const push = buildPlan({ ...base, platforms: [...base.platforms], pace: 'push' }).length
    expect(push).toBeGreaterThan(light)
    expect(buildPlan({ ...base, platforms: [], pace: 'push' })).toEqual([])
  })
  it('adds the smart link to the posts that ask people to listen', () => {
    const plan = buildPlan({ ...base, platforms: [...base.platforms], pace: 'light', link: 'https://fyba.example/l/island' })
    expect(plan.find((p) => p.offset === 0)!.caption).toContain('https://fyba.example/l/island')
  })
  it('names the real weekday and a readable date', () => {
    const plan = buildPlan({ ...base, platforms: [...base.platforms], pace: 'light' })
    expect(plan[0]!.caption).toContain('Wed 20 Jan')
    expect(plan.find((p) => p.offset === -3)!.caption).toContain('Wednesday')
  })
  it('labels days plainly', () => {
    expect(offsetLabel(0)).toBe('Release day')
    expect(offsetLabel(-14)).toBe('2 weeks before')
    expect(offsetLabel(-7)).toBe('1 week before')
    expect(offsetLabel(3)).toBe('3 days after')
    expect(offsetLabel(1)).toBe('1 day after')
  })
})

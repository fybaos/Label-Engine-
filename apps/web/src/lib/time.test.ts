import { describe, expect, it } from 'vitest'
import { addDays, dayKey, daysBetween, endOfDayISO, isEndOfDay, isValidTimeZone, startOfDayISO, timeAgo } from './time'

describe('dayKey', () => {
  it('uses the calendar day in the given zone, not UTC', () => {
    // 04:00 UTC on 3 Dec is still 23:00 on 2 Dec in Kingston (UTC-5).
    expect(dayKey(new Date('2026-12-03T04:00:00Z'), 'America/Jamaica')).toBe('2026-12-02')
    expect(dayKey(new Date('2026-12-03T04:00:00Z'), 'Europe/London')).toBe('2026-12-03')
    expect(dayKey(new Date('2026-12-03T04:00:00Z'), 'Asia/Tokyo')).toBe('2026-12-03')
  })
})

describe('endOfDayISO', () => {
  it('handles zones with no daylight saving', () => {
    expect(endOfDayISO('2026-12-03', 'America/Jamaica')).toBe('2026-12-04T04:59:59.999Z')
  })
  it('handles summer and winter time', () => {
    expect(endOfDayISO('2026-07-01', 'Europe/London')).toBe('2026-07-01T22:59:59.999Z')
    expect(endOfDayISO('2026-12-03', 'Europe/London')).toBe('2026-12-03T23:59:59.999Z')
  })
  it('handles the day the clocks change', () => {
    // New York springs forward on 8 March 2026: the day starts on EST, ends on EDT.
    expect(startOfDayISO(new Date('2026-03-08T12:00:00Z'), 'America/New_York')).toBe('2026-03-08T05:00:00.000Z')
    expect(endOfDayISO('2026-03-08', 'America/New_York')).toBe('2026-03-09T03:59:59.999Z')
  })
  it('round-trips: the end of a day is still that day', () => {
    for (const zone of ['America/Jamaica', 'Europe/London', 'Africa/Lagos', 'Pacific/Auckland', 'America/Los_Angeles']) {
      const iso = endOfDayISO('2026-10-25', zone)
      expect(dayKey(new Date(iso), zone)).toBe('2026-10-25')
      expect(isEndOfDay(new Date(iso), zone)).toBe(true)
    }
  })
})

describe('startOfDayISO', () => {
  it('finds local midnight', () => {
    expect(startOfDayISO(new Date('2026-12-03T10:00:00Z'), 'America/Jamaica')).toBe('2026-12-03T05:00:00.000Z')
  })
})

describe('day arithmetic', () => {
  it('counts calendar days', () => {
    expect(daysBetween('2026-12-01', '2026-12-03')).toBe(2)
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1)
    expect(daysBetween('2026-12-03', '2026-12-01')).toBe(-2)
  })
  it('adds days across months and years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })
})

describe('time zones', () => {
  it('rejects unknown zones', () => {
    expect(isValidTimeZone('America/Jamaica')).toBe(true)
    expect(isValidTimeZone('Mars/Olympus')).toBe(false)
  })
})

describe('timeAgo', () => {
  const now = new Date('2026-12-03T15:00:00Z')
  it('reads naturally', () => {
    expect(timeAgo('2026-12-03T14:59:30Z', now)).toBe('just now')
    expect(timeAgo('2026-12-03T14:59:00Z', now)).toBe('1 minute ago')
    expect(timeAgo('2026-12-03T13:00:00Z', now)).toBe('2 hours ago')
    expect(timeAgo('2026-12-02T15:00:00Z', now)).toBe('yesterday')
    expect(timeAgo('2026-11-28T15:00:00Z', now)).toBe('5 days ago')
  })
})

import { describe, expect, it } from 'vitest'
import { aggregateEarnings, deliveryKind, parseMonth, platformFamily } from './earnings'
import { iso2 } from './iso3'
import { insights, judgeMonth, lastCompleteMonth, platformRates, shiftMonth, trend, type Overview, type SongTotal } from './insights'

const HEADER = {
  'Reporting Period': 'FEB-26',
  'Activity Period': 'February 2026',
  'ISRC Code': 'QZES71900001',
  'Digital Service Provider': 'Spotify',
  Territory: 'JAM',
  Delivery: 'Streaming',
  'Sale or Void': 'Sale',
  Count: '10',
  'Royalty ($US)': '0.025',
}

describe('reading the report', () => {
  it('reads months, kinds of play and countries', () => {
    expect(parseMonth('January 2019')).toBe('2019-01-01')
    expect(parseMonth('SEP-26')).toBe('2026-09-01')
    expect(parseMonth('soon')).toBeNull()
    expect(deliveryKind('Streaming')).toBe('streaming')
    expect(deliveryKind('UGC')).toBe('ugc')
    expect(deliveryKind('Music Video')).toBe('video')
    expect(iso2('JAM')).toBe('JM')
    expect(iso2('ROM')).toBe('RO')
    expect(iso2('N/A')).toBeNull()
  })

  it('adds lines up per song, month, platform and country, and takes voids off', () => {
    const summary = aggregateEarnings([
      HEADER,
      { ...HEADER, Count: '5', 'Royalty ($US)': '0.0125' },
      { ...HEADER, 'Sale or Void': 'Void', Count: '3', 'Royalty ($US)': '-0.0075' },
      { ...HEADER, Territory: 'GBR' },
      { ...HEADER, 'ISRC Code': '', 'Digital Service Provider': 'YouTube Content ID' },
      { ...HEADER, 'Activity Period': '', 'Reporting Period': '' },
    ])
    expect(summary.periods).toEqual(['FEB-26'])
    expect(summary.skipped).toBe(1)
    expect(summary.rows).toContainEqual({
      reporting_period: 'FEB-26',
      month: '2026-02-01',
      isrc: 'QZES71900001',
      platform: 'Spotify',
      country: 'JM',
      delivery: 'streaming',
      units: 12,
      revenue: 0.03,
    })
    expect(summary.rows.find((r) => r.isrc === null)?.platform).toBe('YouTube Content ID')
    expect(summary.units).toBe(32)
  })

  it('groups platform names people know', () => {
    expect(platformFamily('YouTube Content ID')).toBe('YouTube')
    expect(platformFamily('Facebook / Instagram - Revenue Share')).toBe('Facebook and Instagram')
    expect(platformFamily('United Media Agency - BOOM')).toBe('United Media Agency - BOOM')
    expect(platformFamily('Resso (ByteDance)')).toBe('TikTok')
  })
})

function song(isrc: string, series: Record<string, number>): SongTotal {
  const units = Object.values(series).reduce((a, b) => a + b, 0)
  return { isrc, recording_id: null, artist_id: 'artist', units, revenue: units / 400, series }
}

describe('what’s moving', () => {
  it('skips a month that is only partly reported', () => {
    const months = [
      { month: '2026-05', units: 9000, revenue: 20 },
      { month: '2026-06', units: 8000, revenue: 18 },
      { month: '2026-07', units: 8500, revenue: 19 },
      { month: '2026-08', units: 9100, revenue: 21 },
      { month: '2026-09', units: 1200, revenue: 2 },
    ]
    expect(lastCompleteMonth(months)).toBe('2026-08')
    expect(judgeMonth({ months, latest_report: '2026-09' })).toBe('2026-08')
    expect(judgeMonth({ months, latest_report: null })).toBe('2026-08')
    expect(shiftMonth('2026-01', -2)).toBe('2025-11')
    expect(trend({ '2026-08': 900, '2026-07': 300, '2026-06': 300, '2026-05': 300 }, '2026-08')).toEqual({ last: 900, before: 300 })
  })

  it('finds growing, stalled and new songs, and countries heating up', () => {
    const overview: Overview = {
      months: [],
      songs: [
        song('GROW', { '2026-05': 200, '2026-06': 300, '2026-07': 400, '2026-08': 1600 }),
        song('STALL', { '2026-05': 2000, '2026-06': 1800, '2026-07': 1900, '2026-08': 400 }),
        song('NEW', { '2026-08': 40 }),
        song('OLD1', { '2025-01': 3000, '2026-05': 450, '2026-06': 450, '2026-07': 450, '2026-08': 500 }),
        song('OLD2', { '2025-03': 2500, '2026-05': 400, '2026-06': 400, '2026-07': 400, '2026-08': 400 }),
        song('OLD3', { '2025-06': 2000, '2026-05': 300, '2026-06': 300, '2026-07': 300, '2026-08': 300 }),
      ],
      platforms: [],
      countries: [],
      unmatched: 0,
      latest_report: '2026-09',
    }
    const found = insights(overview, [{ isrc: 'GROW', country: 'ZA', last: 900, before: 20 }], '2026-08', (s) => `Song ${s.isrc}`)
    expect(found.map((f) => f.key)).toEqual(['hot_country:GROW:ZA', 'growing:GROW', 'new_flat:NEW', 'stalled:STALL'])
    expect(found[0]?.title).toBe('“Song GROW” is heating up in South Africa')
    expect(found[1]?.detail).toBe('1,600 plays in Aug 2026, up from about 300 a month before.')
    expect(found[2]?.detail).toBe('40 plays in its first month (Aug 2026). Your songs usually do about 2,000.')
    expect(found[3]?.fixes).toHaveLength(3)
  })

  it('works out what each platform pays per 1,000 plays', () => {
    const rates = platformRates([
      { platform: 'Spotify', units: 400000, revenue: 996 },
      { platform: 'Apple Music', units: 50000, revenue: 254.5 },
      { platform: 'iTunes', units: 100, revenue: 70 },
      { platform: 'Snap', units: 300, revenue: 0.2 },
    ])
    expect(rates[0]).toEqual({ platform: 'Spotify', units: 400000, revenue: 996, perThousand: 2.49 })
    expect(rates.find((r) => r.platform === 'Apple Music and iTunes')?.perThousand).toBe(6.48)
    expect(rates.find((r) => r.platform === 'Snapchat')?.perThousand).toBeNull()
  })
})

// Turns a Symphonic earnings report into rows for the numbers tables: one row
// per song, month, platform, country and kind of play, with voided lines
// counted against plays. Pure: no database calls here.
import { cleanCode, isIsrc } from './catalog'
import { iso2 } from './iso3'

export interface StatRow {
  reporting_period: string
  month: string
  isrc: string | null
  platform: string
  country: string | null
  delivery: 'streaming' | 'download' | 'ugc' | 'video' | 'other'
  units: number
  revenue: number
}

export interface EarningsSummary {
  rows: StatRow[]
  periods: string[]
  units: number
  revenue: number
  skipped: number
}

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
}

/** "January 2019" or "JAN-19" -> "2019-01-01"; anything else -> null. */
export function parseMonth(text: string): string | null {
  const clean = text.trim().toLowerCase()
  let m = /^([a-z]+)\s+(\d{4})$/.exec(clean)
  if (m?.[1] && m[2] && MONTHS[m[1]]) return `${m[2]}-${String(MONTHS[m[1]]).padStart(2, '0')}-01`
  m = /^([a-z]{3,4})-(\d{2})$/.exec(clean)
  if (m?.[1] && m[2] && MONTHS[m[1]]) return `20${m[2]}-${String(MONTHS[m[1]]).padStart(2, '0')}-01`
  return null
}

export function deliveryKind(text: string): StatRow['delivery'] {
  const t = text.trim().toLowerCase()
  if (t.includes('stream')) return 'streaming'
  if (t.includes('download')) return 'download'
  if (t.includes('ugc') || t.includes('user generated')) return 'ugc'
  if (t.includes('video')) return 'video'
  return 'other'
}

function number(text: string | undefined): number {
  const n = Number((text ?? '').replace(/[,\s$]/g, ''))
  return Number.isFinite(n) ? n : 0
}

/** Sums the report's lines into one row per song, month, platform, country and kind. */
export function aggregateEarnings(records: Record<string, string>[]): EarningsSummary {
  const rows = new Map<string, StatRow>()
  const periods = new Set<string>()
  let skipped = 0
  let units = 0
  let revenue = 0
  for (const record of records) {
    const month = parseMonth(record['Activity Period'] ?? '') ?? parseMonth(record['Reporting Period'] ?? '')
    const period = (record['Reporting Period'] ?? '').trim().toUpperCase()
    const platform = (record['Digital Service Provider'] ?? '').trim().slice(0, 80)
    if (!month || !period || !platform) {
      skipped += 1
      continue
    }
    const code = cleanCode(record['ISRC Code'] ?? '')
    const isrc = isIsrc(code) ? code : null
    const country = iso2(record['Territory'])
    const delivery = deliveryKind(record['Delivery'] ?? '')
    const isVoid = (record['Sale or Void'] ?? '').trim().toLowerCase() === 'void'
    const count = number(record['Count'])
    const lineUnits = isVoid ? -Math.abs(count) : count
    const lineRevenue = number(record['Royalty ($US)'])
    const key = [period, month, isrc ?? '', platform, country ?? '', delivery].join('|')
    const row = rows.get(key) ?? { reporting_period: period, month, isrc, platform, country, delivery, units: 0, revenue: 0 }
    row.units += lineUnits
    row.revenue += lineRevenue
    rows.set(key, row)
    periods.add(period)
    units += lineUnits
    revenue += lineRevenue
  }
  return {
    rows: [...rows.values()].map((r) => ({ ...r, units: Math.round(r.units), revenue: Math.round(r.revenue * 1e6) / 1e6 })),
    periods: [...periods].sort(),
    units: Math.round(units),
    revenue: Math.round(revenue * 100) / 100,
    skipped,
  }
}

/** Groups Symphonic's many platform names into the ones people know. */
export function platformFamily(name: string): string {
  const n = name.toLowerCase()
  if (n.includes('spotify')) return 'Spotify'
  if (n.includes('apple') || n.includes('itunes')) return 'Apple Music and iTunes'
  if (n.includes('youtube') || n.includes('google play')) return 'YouTube'
  if (n.includes('tiktok') || n.includes('resso') || n.includes('bytedance')) return 'TikTok'
  if (n.includes('facebook') || n.includes('instagram')) return 'Facebook and Instagram'
  if (n.includes('amazon')) return 'Amazon Music'
  if (n.includes('pandora')) return 'Pandora'
  if (n.includes('soundcloud')) return 'SoundCloud'
  if (n.includes('boomplay')) return 'Boomplay'
  if (n.includes('tidal')) return 'TIDAL'
  if (n.includes('deezer')) return 'Deezer'
  if (n.includes('audiomack')) return 'Audiomack'
  if (n.includes('snap')) return 'Snapchat'
  if (n.includes('napster')) return 'Napster'
  return name
}

// What's moving, from monthly distributor numbers: songs growing or stalling,
// countries heating up, new releases that didn't land, and what each platform
// pays. Each finding comes with fixes from the plan's playbooks, ready to put
// on Today. Pure functions over what stats_overview() returns.
import { platformFamily } from './earnings'
import { countryName } from './launch'

export interface MonthTotal {
  month: string
  units: number
  revenue: number
}

export interface SongTotal {
  isrc: string
  recording_id: string | null
  artist_id: string | null
  units: number
  revenue: number
  series: Record<string, number>
}

export interface Overview {
  months: MonthTotal[]
  songs: SongTotal[]
  platforms: { platform: string; units: number; revenue: number }[]
  countries: { country: string; units: number; revenue: number }[]
  unmatched: number
  /** The newest reporting period, YYYY-MM. */
  latest_report: string | null
}

export interface SongCountry {
  isrc: string
  country: string
  last: number
  before: number
}

export type InsightKind = 'growing' | 'hot_country' | 'stalled' | 'new_flat'

export interface Insight {
  key: string
  kind: InsightKind
  isrc: string
  artistId: string | null
  title: string
  detail: string
  fixes: string[]
}

/** "2026-09" -> "2026-06" for n = -3. */
export function shiftMonth(key: string, n: number): string {
  const [y, m] = key.split('-').map(Number)
  const index = (y ?? 1970) * 12 + ((m ?? 1) - 1) + n
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
}

/** "Sep 2026" */
export function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number)
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return `${names[(m ?? 1) - 1]} ${y}`
}

function median(values: number[]): number {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
}

/**
 * The newest month that looks fully reported. Distributors report late, so
 * the latest month is often partial: a month counts once it has at least
 * half the plays of a typical month before it.
 */
export function lastCompleteMonth(months: readonly MonthTotal[]): string | null {
  const sorted = [...months].sort((a, b) => a.month.localeCompare(b.month))
  for (let i = sorted.length - 1; i >= 0; i--) {
    const current = sorted[i]
    if (!current) continue
    const before = sorted.slice(Math.max(0, i - 6), i).map((m) => m.units)
    if (before.length < 3 || current.units >= 0.5 * median(before)) return current.month
  }
  return null
}

/**
 * The month to judge trends on. Each Symphonic report mostly covers the month
 * before it, so with a report for September, August is the newest month that
 * is (nearly) all in. Without reporting periods, fall back to the volume test.
 */
export function judgeMonth(overview: Pick<Overview, 'months' | 'latest_report'>): string | null {
  const newest = [...overview.months].map((m) => m.month).sort().at(-1) ?? null
  if (overview.latest_report && newest) {
    const candidate = shiftMonth(overview.latest_report, -1)
    return candidate < newest ? candidate : newest
  }
  return lastCompleteMonth(overview.months)
}

export function trend(series: Record<string, number>, last: string): { last: number; before: number } {
  const prior = [1, 2, 3].map((n) => series[shiftMonth(last, -n)] ?? 0)
  return { last: series[last] ?? 0, before: prior.reduce((a, b) => a + b, 0) / 3 }
}

export function firstMonth(series: Record<string, number>): string | null {
  const months = Object.keys(series)
    .filter((k) => (series[k] ?? 0) > 0)
    .sort()
  return months[0] ?? null
}

const count = (n: number) => new Intl.NumberFormat('en-US').format(Math.round(n))

export function insights(
  overview: Overview,
  songCountries: readonly SongCountry[],
  last: string,
  titleOf: (song: SongTotal) => string,
): Insight[] {
  const out: Insight[] = []
  const month = monthLabel(last)
  const songs = new Map(overview.songs.map((s) => [s.isrc, s]))

  // New releases that didn't land: first month well under the catalog's usual first month.
  const older = overview.songs
    .map((s) => firstMonth(s.series))
    .map((f, i) => ({ f, song: overview.songs[i] }))
    .filter((x): x is { f: string; song: SongTotal } => !!x.f && !!x.song && x.f < shiftMonth(last, -2))
    .map(({ f, song }) => song.series[f] ?? 0)
  const usualFirst = median(older)

  for (const song of overview.songs) {
    const name = titleOf(song)
    const { last: now, before } = trend(song.series, last)
    const first = firstMonth(song.series)
    if (first && first >= shiftMonth(last, -2) && older.length >= 3 && usualFirst >= 200) {
      const firstUnits = song.series[first] ?? 0
      if (firstUnits < 0.25 * usualFirst) {
        out.push({
          key: `new_flat:${song.isrc}`,
          kind: 'new_flat',
          isrc: song.isrc,
          artistId: song.artist_id,
          title: `“${name}” hasn’t found its audience yet`,
          detail: `${count(firstUnits)} plays in its first month (${monthLabel(first)}). Your songs usually do about ${count(usualFirst)}.`,
          fixes: [
            `Run the launch checklist for “${name}” again: links, messages, pitch`,
            `Post three clips of “${name}” this week`,
            `Send “${name}” to DJs and selectors`,
          ],
        })
        continue
      }
    }
    if (now >= 300 && (before === 0 ? first !== null && first < last : now >= 1.5 * before)) {
      out.push({
        key: `growing:${song.isrc}`,
        kind: 'growing',
        isrc: song.isrc,
        artistId: song.artist_id,
        title: `“${name}” is growing`,
        detail:
          before > 0
            ? `${count(now)} plays in ${month}, up from about ${count(before)} a month before.`
            : `${count(now)} plays in ${month}, after a quiet spell.`,
        fixes: [
          `Make three new clips of “${name}” while it’s moving`,
          `Pitch “${name}” to playlist curators and DJs`,
          `Try a small ad test to the “${name}” smart link`,
        ],
      })
    } else if (before >= 500 && now <= 0.5 * before) {
      out.push({
        key: `stalled:${song.isrc}`,
        kind: 'stalled',
        isrc: song.isrc,
        artistId: song.artist_id,
        title: `“${name}” has slowed down`,
        detail: `${count(now)} plays in ${month}, down from about ${count(before)} a month.`,
        fixes: [
          `New visual or lyric video for “${name}”`,
          `Remix, dub or acapella pack for “${name}”`,
          `Re-promote “${name}” with a fresh angle`,
        ],
      })
    }
  }

  // Countries heating up for a song: at least double its usual plays there.
  const hot = songCountries
    .filter((c) => c.last >= 100 && c.last >= 2 * Math.max(c.before, 1))
    .sort((a, b) => b.last - a.last)
    .slice(0, 6)
  for (const c of hot) {
    const song = songs.get(c.isrc)
    if (!song) continue
    const name = titleOf(song)
    const where = countryName(c.country)
    out.push({
      key: `hot_country:${c.isrc}:${c.country}`,
      kind: 'hot_country',
      isrc: c.isrc,
      artistId: song.artist_id,
      title: `“${name}” is heating up in ${where}`,
      detail:
        c.before >= 1
          ? `${count(c.last)} plays there in ${month}, up from about ${count(c.before)} a month.`
          : `${count(c.last)} plays there in ${month}, from almost none before.`,
      fixes: [
        `Post “${name}” clips at ${where}’s busiest hours`,
        `Pitch “${name}” to curators and DJs in ${where}`,
        `Look for a show, dubplate or radio slot in ${where}`,
      ],
    })
  }

  const order: Record<InsightKind, number> = { hot_country: 0, growing: 1, new_flat: 2, stalled: 3 }
  return out.sort((a, b) => order[a.kind] - order[b.kind])
}

export interface PlatformRate {
  platform: string
  units: number
  revenue: number
  /** US dollars per 1,000 plays, or null when there are too few plays to say. */
  perThousand: number | null
}

/** What each platform family pays per 1,000 plays, biggest first. */
export function platformRates(platforms: Overview['platforms']): PlatformRate[] {
  const families = new Map<string, { units: number; revenue: number }>()
  for (const p of platforms) {
    const family = platformFamily(p.platform)
    const row = families.get(family) ?? { units: 0, revenue: 0 }
    row.units += p.units
    row.revenue += p.revenue
    families.set(family, row)
  }
  return [...families.entries()]
    .map(([platform, r]) => ({
      platform,
      units: r.units,
      revenue: Math.round(r.revenue * 100) / 100,
      perThousand: r.units >= 1000 ? Math.round((r.revenue / r.units) * 1000 * 100) / 100 : null,
    }))
    .sort((a, b) => b.units - a.units)
}

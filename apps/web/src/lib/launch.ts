// The launch kit: the plan timed from release day (mirrors private.launch_template()
// in supabase/migrations/20261204000001_launch.sql), the Spotify pitch, links
// found through Odesli, and the smart link's numbers.
import type { ReleaseType } from './catalog'
import { PLATFORM_ORDER, type Platform } from './platforms'
import { addDays, daysBetween } from './time'

export type LaunchStepKey =
  | 'deliver'
  | 'smart_link'
  | 'pitch'
  | 'clips'
  | 'dj_pack'
  | 'pitch_deadline'
  | 'tease'
  | 'blast'
  | 'release_day'
  | 'first_48h'
  | 'week_one'

export interface LaunchStepInfo {
  key: LaunchStepKey
  offset: number
  title: string
}

export const LAUNCH_STEPS: LaunchStepInfo[] = [
  { key: 'deliver', offset: -28, title: 'Deliver to Symphonic' },
  { key: 'smart_link', offset: -21, title: 'Put the smart link live' },
  { key: 'pitch', offset: -21, title: 'Pitch to Spotify editorial' },
  { key: 'clips', offset: -14, title: 'Pick the hooks for clips' },
  { key: 'dj_pack', offset: -10, title: 'Send the DJ pack' },
  { key: 'pitch_deadline', offset: -7, title: 'Last day to pitch Spotify' },
  { key: 'tease', offset: -3, title: 'Post the first teaser' },
  { key: 'blast', offset: -1, title: 'Line up release-day messages' },
  { key: 'release_day', offset: 0, title: 'Release day: share it everywhere' },
  { key: 'first_48h', offset: 2, title: 'Check the first 48 hours' },
  { key: 'week_one', offset: 7, title: 'Week-one review' },
]

/** Spotify takes editorial pitches for singles, EPs and albums, not compilations or riddims. */
export function canPitch(type: ReleaseType): boolean {
  return type !== 'compilation' && type !== 'riddim'
}

export function stepsFor(type: ReleaseType): LaunchStepInfo[] {
  return canPitch(type) ? LAUNCH_STEPS : LAUNCH_STEPS.filter((s) => s.key !== 'pitch' && s.key !== 'pitch_deadline')
}

export function stepDate(releaseDate: string, offset: number): string {
  return addDays(releaseDate, offset)
}

/** The last day Spotify accepts an editorial pitch: 7 days before release. */
export function pitchDeadline(releaseDate: string): string {
  return addDays(releaseDate, -7)
}

export type PitchWindow =
  | { state: 'no-date' }
  | { state: 'open'; deadline: string; daysLeft: number }
  | { state: 'closed'; deadline: string }

export function pitchWindow(releaseDate: string | null, today: string): PitchWindow {
  if (!releaseDate) return { state: 'no-date' }
  const deadline = pitchDeadline(releaseDate)
  const daysLeft = daysBetween(today, deadline)
  return daysLeft >= 0 ? { state: 'open', deadline, daysLeft } : { state: 'closed', deadline }
}

export const GENRE_SUGGESTIONS = ['Dancehall', 'Reggae', 'Afrobeats', 'Afro Dancehall', 'Soca', 'Hip-Hop', 'R&B', 'Pop', 'Gospel']
export const MOOD_SUGGESTIONS = ['Energetic', 'Party', 'Sexy', 'Romantic', 'Happy', 'Chill', 'Empowering', 'Dark', 'Reflective']
export const STYLE_SUGGESTIONS = ['Riddim', 'Bashment', 'Roots', 'Lovers Rock', 'Trap Dancehall', 'Rap', 'Acoustic', 'Club']
export const INSTRUMENT_SUGGESTIONS = ['Drum machine', 'Bass', 'Synthesizer', 'Keys', 'Guitar', 'Horns', 'Percussion', 'Strings']

export interface PitchFields {
  genres: string[]
  moods: string[]
  styles: string[]
  instruments: string[]
  language: string | null
  hometown: string | null
  description: string | null
}

/** A first draft of the description from what's filled in; you rewrite it in your own words. */
export function draftDescription(input: {
  title: string
  artist: string
  type: ReleaseType
  genres: string[]
  moods: string[]
  hometown: string | null
  story: string | null
}): string {
  const kind = input.type === 'single' ? 'single' : input.type === 'ep' ? 'EP' : input.type === 'album' ? 'album' : 'release'
  const mood = input.moods[0]?.toLowerCase()
  const genre = input.genres[0] ?? 'new'
  const from = input.hometown ? ` from ${input.hometown}` : ''
  const words = `${mood ? `${mood} ` : ''}${genre} ${kind}`
  const lead = `“${input.title}” is ${/^[aeiou]/i.test(words) ? 'an' : 'a'} ${words} by ${input.artist}${from}.`
  const story = input.story?.trim() ? ` ${input.story.trim()}` : ''
  return `${lead}${story}`.slice(0, 500)
}

/** Everything Spotify for Artists asks, in one block to keep beside the form while you fill it in. */
export function pitchSheet(input: PitchFields & { song: string; artist: string; releaseDate: string | null }): string {
  const lines = [
    `Song: ${input.song} by ${input.artist}`,
    input.releaseDate ? `Release date: ${input.releaseDate}` : null,
    input.genres.length ? `Genres: ${input.genres.join(', ')}` : null,
    input.styles.length ? `Styles: ${input.styles.join(', ')}` : null,
    input.moods.length ? `Moods: ${input.moods.join(', ')}` : null,
    input.instruments.length ? `Instruments: ${input.instruments.join(', ')}` : null,
    input.language ? `Language: ${input.language}` : null,
    input.hometown ? `Hometown: ${input.hometown}` : null,
    '',
    input.description ?? '',
  ]
  return lines.filter((l): l is string => l !== null).join('\n').trim()
}

// -----------------------------------------------------------------------------
// Odesli (song.link) finds the same song on the other platforms
// -----------------------------------------------------------------------------
const ODESLI: Record<string, Platform> = {
  spotify: 'spotify',
  appleMusic: 'apple_music',
  youtubeMusic: 'youtube_music',
  youtube: 'youtube',
  audiomack: 'audiomack',
  boomplay: 'boomplay',
  amazonMusic: 'amazon_music',
  deezer: 'deezer',
  tidal: 'tidal',
  soundcloud: 'soundcloud',
  itunes: 'itunes',
  anghami: 'anghami',
  pandora: 'pandora',
}

export function linksFromOdesli(response: unknown): { platform: Platform; url: string }[] {
  const byPlatform = (response as { linksByPlatform?: Record<string, { url?: unknown }> } | null)?.linksByPlatform
  if (!byPlatform || typeof byPlatform !== 'object') return []
  const out: { platform: Platform; url: string }[] = []
  for (const [key, entry] of Object.entries(byPlatform)) {
    const platform = ODESLI[key]
    const url = typeof entry?.url === 'string' ? entry.url : null
    if (platform && url && /^https:\/\/\S+$/.test(url)) out.push({ platform, url })
  }
  return out.sort((a, b) => PLATFORM_ORDER.indexOf(a.platform) - PLATFORM_ORDER.indexOf(b.platform))
}

/** Asks Odesli for the other platforms' links to a song that's already out. */
export async function findLinks(url: string, country = 'US'): Promise<{ platform: Platform; url: string }[]> {
  const endpoint = `https://api.song.link/v1-alpha.1/links?url=${encodeURIComponent(url)}&userCountry=${encodeURIComponent(country)}`
  const response = await fetch(endpoint)
  if (response.status === 429) throw new Error('Odesli is busy. Try again in a minute.')
  if (!response.ok) throw new Error('Odesli couldn’t find that song. Paste the links yourself.')
  return linksFromOdesli(await response.json())
}

// -----------------------------------------------------------------------------
// Numbers
// -----------------------------------------------------------------------------
export interface LinkEvent {
  kind: 'view' | 'click' | 'signup'
  platform: string | null
  country: string | null
  visitor: string | null
  created_at: string
}

export interface LinkStats {
  views: number
  visitors: number
  clicks: number
  signups: number
  /** Clicks out per view, 0..1. */
  clickRate: number
  platforms: { platform: string; clicks: number }[]
  countries: { country: string; views: number; clicks: number }[]
  /** Views per day for the last `days` days, oldest first. */
  daily: number[]
}

export function linkStats(events: readonly LinkEvent[], todayKey: string, days = 14): LinkStats {
  const views = events.filter((e) => e.kind === 'view')
  const clicks = events.filter((e) => e.kind === 'click')
  const platforms = new Map<string, number>()
  for (const e of clicks) if (e.platform) platforms.set(e.platform, (platforms.get(e.platform) ?? 0) + 1)
  const countries = new Map<string, { views: number; clicks: number }>()
  for (const e of [...views, ...clicks]) {
    if (!e.country) continue
    const row = countries.get(e.country) ?? { views: 0, clicks: 0 }
    if (e.kind === 'view') row.views += 1
    else row.clicks += 1
    countries.set(e.country, row)
  }
  const start = addDays(todayKey, -(days - 1))
  const daily = Array.from({ length: days }, () => 0)
  for (const e of views) {
    const index = daysBetween(start, e.created_at.slice(0, 10))
    if (index >= 0 && index < days) daily[index] = (daily[index] ?? 0) + 1
  }
  return {
    views: views.length,
    visitors: new Set(views.map((e) => e.visitor).filter(Boolean)).size,
    clicks: clicks.length,
    signups: events.filter((e) => e.kind === 'signup').length,
    clickRate: views.length ? clicks.length / views.length : 0,
    platforms: [...platforms.entries()].map(([platform, n]) => ({ platform, clicks: n })).sort((a, b) => b.clicks - a.clicks),
    countries: [...countries.entries()]
      .map(([country, n]) => ({ country, ...n }))
      .sort((a, b) => b.views + b.clicks - (a.views + a.clicks)),
    daily,
  }
}

export function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code
  } catch {
    return code
  }
}

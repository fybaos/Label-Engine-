// Where people listen. Shared by the app and the smart link worker.

export type Platform =
  | 'spotify'
  | 'apple_music'
  | 'youtube_music'
  | 'youtube'
  | 'audiomack'
  | 'boomplay'
  | 'amazon_music'
  | 'deezer'
  | 'tidal'
  | 'soundcloud'
  | 'bandcamp'
  | 'itunes'
  | 'anghami'
  | 'pandora'
  | 'other'

/** The order a smart link lists platforms in, most used first for reggae and dancehall audiences. */
export const PLATFORM_ORDER: Platform[] = [
  'spotify',
  'apple_music',
  'youtube_music',
  'youtube',
  'audiomack',
  'boomplay',
  'amazon_music',
  'deezer',
  'tidal',
  'soundcloud',
  'bandcamp',
  'itunes',
  'anghami',
  'pandora',
  'other',
]

export const PLATFORM_LABELS: Record<Platform, string> = {
  spotify: 'Spotify',
  apple_music: 'Apple Music',
  youtube_music: 'YouTube Music',
  youtube: 'YouTube',
  audiomack: 'Audiomack',
  boomplay: 'Boomplay',
  amazon_music: 'Amazon Music',
  deezer: 'Deezer',
  tidal: 'TIDAL',
  soundcloud: 'SoundCloud',
  bandcamp: 'Bandcamp',
  itunes: 'iTunes Store',
  anghami: 'Anghami',
  pandora: 'Pandora',
  other: 'Other',
}

/** What the button says once the music is out. */
export function platformAction(platform: string): string {
  if (platform === 'youtube') return 'Watch'
  if (platform === 'itunes' || platform === 'bandcamp') return 'Buy'
  return 'Play'
}

export function platformLabel(platform: string, custom?: string | null): string {
  if (custom && custom.trim()) return custom.trim()
  return PLATFORM_LABELS[platform as Platform] ?? 'Listen'
}

const HOSTS: [RegExp, Platform][] = [
  [/(^|\.)open\.spotify\.com$|(^|\.)spotify\.link$/, 'spotify'],
  [/(^|\.)music\.apple\.com$/, 'apple_music'],
  [/(^|\.)music\.youtube\.com$/, 'youtube_music'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube'],
  [/(^|\.)audiomack\.com$/, 'audiomack'],
  [/(^|\.)boomplay(music)?\.com$/, 'boomplay'],
  [/(^|\.)music\.amazon\.[a-z.]+$|(^|\.)amazon\.[a-z.]+$/, 'amazon_music'],
  [/(^|\.)deezer\.(com|page\.link)$/, 'deezer'],
  [/(^|\.)tidal\.com$/, 'tidal'],
  [/(^|\.)soundcloud\.com$/, 'soundcloud'],
  [/(^|\.)bandcamp\.com$/, 'bandcamp'],
  [/(^|\.)itunes\.apple\.com$/, 'itunes'],
  [/(^|\.)anghami\.com$/, 'anghami'],
  [/(^|\.)pandora\.com$/, 'pandora'],
]

/** Guesses the platform from a pasted link: https://open.spotify.com/track/... -> spotify. */
export function platformFromUrl(url: string): Platform | null {
  try {
    const host = new URL(url.trim()).hostname.toLowerCase()
    for (const [pattern, platform] of HOSTS) if (pattern.test(host)) return platform
    return null
  } catch {
    return null
  }
}

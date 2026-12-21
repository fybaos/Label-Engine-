// A posting plan around a release, built from rules (no AI needed): what to
// post each day from two weeks before release to two weeks after, on which
// platform, with a hook idea and a caption to start from. The planner can
// save each day as a draft post; nothing is approved or posted for you.
import { addDays } from './time'
import type { SocialPlatform } from './posting'

export interface PlanInput {
  title: string
  artist: string
  releaseDate: string // YYYY-MM-DD
  link?: string
  platforms: SocialPlatform[]
  /** 'light' is about 3 posts a week, 'steady' most days, 'push' every day plus extras. */
  pace: 'light' | 'steady' | 'push'
}

export interface PlanItem {
  day: string // YYYY-MM-DD
  offset: number // days from release (negative before)
  platform: SocialPlatform
  format: string
  idea: string
  caption: string
}

interface Beat {
  offset: number
  pace: PlanInput['pace'][]
  platforms: SocialPlatform[] // preferred order; the first one the label uses wins
  format: string
  idea: string
  caption: (i: PlanInput) => string
}

const ALL: PlanInput['pace'][] = ['light', 'steady', 'push']
const STEADY: PlanInput['pace'][] = ['steady', 'push']
const PUSH: PlanInput['pace'][] = ['push']

const tag = (i: PlanInput) => (i.link ? `\n\n${i.link}` : '')

/** "Wed 20 Jan" from 2027-01-20. */
export function niceDate(day: string): string {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`))
}
const weekday = (day: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`))

const BEATS: Beat[] = [
  { offset: -14, pace: ALL, platforms: ['instagram', 'tiktok', 'x'], format: 'Photo or short clip', idea: 'Announce the song with the cover art and the date.', caption: (i) => `New music. "${i.title}" out ${niceDate(i.releaseDate)}.` },
  { offset: -12, pace: STEADY, platforms: ['tiktok', 'instagram'], format: '7 to 10 second clip', idea: 'Studio moment: the hook playing, a reaction, no explaining.', caption: (i) => `This one different. "${i.title}" soon.` },
  { offset: -10, pace: ALL, platforms: ['tiktok', 'instagram', 'youtube'], format: 'Hook clip', idea: 'First play of the hook. Put the catchiest 8 seconds first.', caption: (i) => `Who ready for "${i.title}"?` },
  { offset: -8, pace: PUSH, platforms: ['x', 'facebook'], format: 'Text post', idea: 'Ask fans to finish a lyric from the hook.', caption: () => `Finish the line 👇` },
  { offset: -7, pace: ALL, platforms: ['instagram', 'tiktok'], format: 'Story with link', idea: 'Pre-save or join the list for a first listen. One clear ask.', caption: (i) => `Pre-save "${i.title}" and get it first.${tag(i)}` },
  { offset: -5, pace: STEADY, platforms: ['tiktok', 'instagram'], format: 'Meme with the song', idea: 'A relatable caption meme over the hook (Memes screen).', caption: () => `Tag the one who does this.` },
  { offset: -3, pace: ALL, platforms: ['tiktok', 'instagram', 'youtube'], format: 'Dance or challenge clip', idea: 'Start a simple move or a duet prompt fans can copy.', caption: (i) => `Show me your version. "${i.title}" ${weekday(i.releaseDate)}.` },
  { offset: -1, pace: STEADY, platforms: ['instagram', 'x', 'whatsapp_channel'], format: 'Countdown', idea: 'Tomorrow. Short, excited, with the cover.', caption: (i) => `Tomorrow. "${i.title}".` },
  { offset: 0, pace: ALL, platforms: ['instagram', 'tiktok', 'x', 'facebook', 'youtube', 'whatsapp_channel'], format: 'Release post', idea: 'Out now everywhere. Link in bio and stories, pin it.', caption: (i) => `"${i.title}" out now everywhere.${tag(i)}` },
  { offset: 0, pace: STEADY, platforms: ['tiktok', 'instagram'], format: 'Hook clip', idea: 'Same hook, new angle: a reaction or lyric on screen.', caption: (i) => `"${i.title}" out now. Run it up.` },
  { offset: 1, pace: STEADY, platforms: ['instagram', 'x'], format: 'Thank-you post', idea: 'Repost the first fans who shared it.', caption: () => `Big up everybody playing it already.` },
  { offset: 2, pace: ALL, platforms: ['tiktok', 'instagram', 'youtube'], format: 'Behind the song', idea: 'Tell the story behind one line in under 15 seconds.', caption: (i) => `The story behind "${i.title}".` },
  { offset: 4, pace: PUSH, platforms: ['tiktok', 'instagram'], format: 'Fan duet or stitch', idea: 'Stitch or duet the best fan video so far.', caption: () => `Unno a mad me 😂` },
  { offset: 5, pace: STEADY, platforms: ['tiktok', 'instagram', 'youtube'], format: 'Lyric clip', idea: 'Big lyrics on screen over the second-best part.', caption: (i) => `Save this one. "${i.title}".` },
  { offset: 7, pace: ALL, platforms: ['instagram', 'tiktok', 'x'], format: 'One-week post', idea: 'Week one: a number, a city or a fan reaction worth sharing.', caption: (i) => `One week of "${i.title}". Thank you.` },
  { offset: 9, pace: PUSH, platforms: ['youtube', 'tiktok'], format: 'Short with a new hook', idea: 'Try a different first 3 seconds and see if it travels further.', caption: (i) => `"${i.title}" 🔥` },
  { offset: 11, pace: STEADY, platforms: ['tiktok', 'instagram'], format: 'Meme with the song', idea: 'Second meme, built on what fans are commenting.', caption: () => `This is a sign.` },
  { offset: 14, pace: ALL, platforms: ['instagram', 'tiktok', 'youtube'], format: 'Performance or live clip', idea: 'A live or acoustic take to keep it moving into week three.', caption: (i) => `"${i.title}" live.` },
]

/** The plan for a release, in date order. Platforms the label doesn't use are skipped. */
export function buildPlan(input: PlanInput): PlanItem[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.releaseDate) || !input.platforms.length) return []
  const uses = new Set(input.platforms)
  const out: PlanItem[] = []
  for (const beat of BEATS) {
    if (!beat.pace.includes(input.pace)) continue
    const platform = beat.platforms.find((p) => uses.has(p)) ?? input.platforms[0]!
    out.push({
      day: addDays(input.releaseDate, beat.offset),
      offset: beat.offset,
      platform,
      format: beat.format,
      idea: beat.idea,
      caption: beat.caption(input),
    })
  }
  return out
}

/** "2 weeks before", "Release day", "3 days after". */
export function offsetLabel(offset: number): string {
  if (offset === 0) return 'Release day'
  const n = Math.abs(offset)
  const unit = n % 7 === 0 ? `${n / 7} week${n === 7 ? '' : 's'}` : `${n} day${n === 1 ? '' : 's'}`
  return `${unit} ${offset < 0 ? 'before' : 'after'}`
}

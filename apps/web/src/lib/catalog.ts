// Catalog rows (matching supabase/migrations/20261203000001_catalog.sql),
// code clean-up that mirrors the database, and the "what's missing" rules.

export type ReleaseType = 'single' | 'ep' | 'album' | 'riddim' | 'compilation'
export type ReleaseStatus = 'planning' | 'in_progress' | 'submitted' | 'live' | 'taken_down'
export type WriterRole = 'composer_lyricist' | 'composer' | 'lyricist' | 'arranger'
export type CreditRole =
  | 'featured_artist'
  | 'producer'
  | 'co_producer'
  | 'recording_engineer'
  | 'mixing_engineer'
  | 'mastering_engineer'
  | 'vocalist'
  | 'musician'
export type RegistrationStatus = 'not_started' | 'prepared' | 'submitted' | 'accepted' | 'needs_attention'

export const SOCIETIES = [
  'BMI', 'ASCAP', 'SESAC', 'Songtrust', 'MLC', 'SoundExchange', 'JACAP', 'JAMMS', 'PPL', 'PRS', 'SOCAN', 'Other',
] as const
export type Society = (typeof SOCIETIES)[number]

/** Performing rights organisations (a song needs one of these, or Songtrust). */
export const PROS: readonly Society[] = ['BMI', 'ASCAP', 'SESAC', 'JACAP', 'PRS', 'SOCAN']

export interface Party {
  id: string
  org_id: string
  name: string
  kind: 'person' | 'company'
  email: string | null
  country: string | null
  pro: Society | null
  ipi: string | null
  publisher_name: string | null
}

export interface Release {
  id: string
  org_id: string
  artist_id: string
  title: string
  version: string | null
  release_type: ReleaseType
  status: ReleaseStatus
  release_date: string | null
  upc: string | null
  catalog_number: string | null
  distributor: string | null
  label_name: string | null
  notes: string | null
  created_at: string
  artwork_path: string | null
  artwork_small_path: string | null
  link_slug: string | null
  link_live: boolean
  link_note: string | null
}

export interface Work {
  id: string
  org_id: string
  artist_id: string | null
  title: string
  iswc: string | null
}

export interface Recording {
  id: string
  org_id: string
  artist_id: string
  work_id: string | null
  title: string
  version: string | null
  isrc: string | null
  duration_seconds: number | null
  explicit: boolean
}

export interface ReleaseTrack {
  id: string
  org_id: string
  release_id: string
  recording_id: string
  disc_number: number
  track_number: number
}

export interface WorkWriter {
  id: string
  work_id: string
  party_id: string
  role: WriterRole
  share: number
}

export interface Credit {
  id: string
  recording_id: string
  party_id: string
  role: CreditRole
  detail: string | null
}

export interface Registration {
  id: string
  work_id: string | null
  recording_id: string | null
  society: Society
  status: RegistrationStatus
  reference: string | null
  submitted_on: string | null
  lod_on_file: boolean
}

export interface CatalogData {
  releases: Release[]
  works: Work[]
  recordings: Recording[]
  tracks: ReleaseTrack[]
  writers: WorkWriter[]
  credits: Credit[]
  registrations: Registration[]
  parties: Party[]
}

export const COLUMNS = {
  parties: 'id, org_id, name, kind, email, country, pro, ipi, publisher_name',
  releases:
    'id, org_id, artist_id, title, version, release_type, status, release_date, upc, catalog_number, distributor, label_name, notes, created_at, artwork_path, artwork_small_path, link_slug, link_live, link_note',
  works: 'id, org_id, artist_id, title, iswc',
  recordings: 'id, org_id, artist_id, work_id, title, version, isrc, duration_seconds, explicit',
  tracks: 'id, org_id, release_id, recording_id, disc_number, track_number',
  writers: 'id, work_id, party_id, role, share',
  credits: 'id, recording_id, party_id, role, detail',
  registrations: 'id, work_id, recording_id, society, status, reference, submitted_on, lod_on_file',
} as const

export const RELEASE_TYPE_LABELS: Record<ReleaseType, string> = {
  single: 'Single',
  ep: 'EP',
  album: 'Album',
  riddim: 'Riddim',
  compilation: 'Compilation',
}

export const RELEASE_STATUS_LABELS: Record<ReleaseStatus, string> = {
  planning: 'Planning',
  in_progress: 'In progress',
  submitted: 'Sent to distributor',
  live: 'Live',
  taken_down: 'Taken down',
}

export const WRITER_ROLE_LABELS: Record<WriterRole, string> = {
  composer_lyricist: 'Music and lyrics',
  composer: 'Music',
  lyricist: 'Lyrics',
  arranger: 'Arranger',
}

export const CREDIT_ROLE_LABELS: Record<CreditRole, string> = {
  featured_artist: 'Featured artist',
  producer: 'Producer',
  co_producer: 'Co-producer',
  recording_engineer: 'Recording engineer',
  mixing_engineer: 'Mix engineer',
  mastering_engineer: 'Mastering engineer',
  vocalist: 'Vocalist',
  musician: 'Musician',
}

export const REGISTRATION_STATUS_LABELS: Record<RegistrationStatus, string> = {
  not_started: 'Not started',
  prepared: 'Ready to file',
  submitted: 'Filed',
  accepted: 'Confirmed',
  needs_attention: 'Needs attention',
}

// ---------------------------------------------------------------------------
// Codes: same clean-up as private.normalize_code() in the database
// ---------------------------------------------------------------------------
export function cleanCode(value: string | null | undefined): string {
  return (value ?? '').replace(/[\s.\-]/g, '').toUpperCase()
}

export const isIsrc = (v: string) => /^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/.test(v)
export const isUpc = (v: string) => /^[0-9]{12,14}$/.test(v)
export const isIswc = (v: string) => /^T[0-9]{10}$/.test(v)
export const isIpi = (v: string) => /^[0-9]{9,11}$/.test(v)

/** "USABC2600001" -> "US-ABC-26-00001" for reading. */
export function formatIsrc(isrc: string | null): string {
  if (!isrc || isrc.length !== 12) return isrc ?? ''
  return `${isrc.slice(0, 2)}-${isrc.slice(2, 5)}-${isrc.slice(5, 7)}-${isrc.slice(7)}`
}

/** "T1234567890" -> "T-123.456.789-0" for reading. */
export function formatIswc(iswc: string | null): string {
  if (!iswc || iswc.length !== 11) return iswc ?? ''
  return `T-${iswc.slice(1, 4)}.${iswc.slice(4, 7)}.${iswc.slice(7, 10)}-${iswc.slice(10)}`
}

/** "3:05" or "185" -> 185 seconds; null when unreadable. */
export function parseDuration(text: string): number | null {
  const t = text.trim()
  if (!t) return null
  const parts = t.split(':').map((p) => p.trim())
  if (parts.some((p) => !/^\d+$/.test(p)) || parts.length > 3) return null
  const nums = parts.map(Number)
  const seconds = nums.reduce((total, n) => total * 60 + n, 0)
  if (parts.length > 1 && nums.slice(1).some((n) => n >= 60)) return null
  return seconds > 0 && seconds <= 7200 ? seconds : null
}

export function formatDuration(seconds: number | null): string {
  if (!seconds) return ''
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

// ---------------------------------------------------------------------------
// What's missing
// ---------------------------------------------------------------------------
export type IssueLevel = 'blocker' | 'todo'

export interface Issue {
  key: string
  level: IssueLevel
  text: string
}

const FILED: readonly RegistrationStatus[] = ['submitted', 'accepted']

function filed(regs: readonly Registration[], society: Society): boolean {
  return regs.some((r) => r.society === society && FILED.includes(r.status))
}

export function splitTotal(writers: readonly WorkWriter[]): number {
  return Math.round(writers.reduce((t, w) => t + Number(w.share), 0) * 100) / 100
}

/** Everything a recording still needs to earn everywhere it can. */
export function recordingIssues(recording: Recording, data: CatalogData): Issue[] {
  const issues: Issue[] = []
  const add = (key: string, level: IssueLevel, text: string) => issues.push({ key: `${recording.id}:${key}`, level, text })
  const parties = new Map(data.parties.map((p) => [p.id, p]))

  if (!recording.isrc) add('isrc', 'blocker', 'Add the ISRC')

  const work = recording.work_id ? data.works.find((w) => w.id === recording.work_id) : undefined
  if (!work) {
    add('work', 'todo', 'Add the songwriting details')
  } else {
    const writers = data.writers.filter((w) => w.work_id === work.id)
    if (!writers.length) {
      add('writers', 'todo', 'Add the songwriters and their splits')
    } else {
      const total = splitTotal(writers)
      if (total !== 100) add('splits', 'todo', `Splits add up to ${total}%, not 100%`)
      for (const w of writers) {
        const p = parties.get(w.party_id)
        if (!p) continue
        if (!p.pro) add(`pro:${p.id}`, 'todo', `${p.name} needs a PRO (BMI, JACAP, PRS…)`)
        if (!p.ipi) add(`ipi:${p.id}`, 'todo', `${p.name} needs an IPI number`)
      }
    }
    const workRegs = data.registrations.filter((r) => r.work_id === work.id)
    const viaSongtrust = filed(workRegs, 'Songtrust')
    if (!viaSongtrust && !PROS.some((s) => filed(workRegs, s))) {
      add('pro-reg', 'todo', 'Register the song with a PRO or Songtrust')
    }
    if (!viaSongtrust && !filed(workRegs, 'MLC')) {
      add('mlc', 'todo', 'Register the song with The MLC (US streaming mechanicals)')
    }
  }

  const credits = data.credits.filter((c) => c.recording_id === recording.id)
  const hasProducer = credits.some((c) => c.role === 'producer' || c.role === 'co_producer')
  if (!hasProducer) add('producer', 'todo', 'Credit the producer')

  const recRegs = data.registrations.filter((r) => r.recording_id === recording.id)
  if (!filed(recRegs, 'SoundExchange')) add('sx', 'todo', 'Register the recording with SoundExchange')
  if (hasProducer && !recRegs.some((r) => r.society === 'SoundExchange' && r.lod_on_file)) {
    add('lod', 'todo', 'Get a letter of direction so SoundExchange pays the producer')
  }

  if (recording.explicit && work) {
    const clean = data.recordings.some(
      (r) => r.id !== recording.id && r.work_id === work.id && /clean|radio/i.test(r.version ?? ''),
    )
    if (!clean) add('clean', 'todo', 'Make a clean version for radio')
  }
  return issues
}

export function releaseTracks(release: Release, data: CatalogData) {
  return data.tracks
    .filter((t) => t.release_id === release.id)
    .sort((a, b) => a.disc_number - b.disc_number || a.track_number - b.track_number)
    .map((t) => ({ track: t, recording: data.recordings.find((r) => r.id === t.recording_id) }))
}

/** Release-level gaps first, then each track's, prefixed with its number. */
export function releaseIssues(release: Release, data: CatalogData): Issue[] {
  const issues: Issue[] = []
  const sent = release.status === 'submitted' || release.status === 'live'
  if (!release.release_date) issues.push({ key: `${release.id}:date`, level: 'blocker', text: 'Set a release date' })
  if (!release.upc) {
    issues.push({
      key: `${release.id}:upc`,
      level: sent ? 'blocker' : 'todo',
      text: sent ? 'Add the UPC' : 'Add the UPC once your distributor gives you one',
    })
  }
  const tracks = releaseTracks(release, data)
  if (!tracks.length) issues.push({ key: `${release.id}:tracks`, level: 'blocker', text: 'Add the tracks' })
  for (const { track, recording } of tracks) {
    if (!recording) continue
    for (const issue of recordingIssues(recording, data)) {
      issues.push({ ...issue, text: `Track ${track.track_number}: ${issue.text}` })
    }
  }
  return issues
}

export function issueSummary(issues: readonly Issue[]): string {
  if (!issues.length) return 'All set'
  const blockers = issues.filter((i) => i.level === 'blocker').length
  return blockers ? `${issues.length} to fix, ${blockers} before release` : `${issues.length} to fix`
}

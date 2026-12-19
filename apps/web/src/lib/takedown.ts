// Phase 10, protection: takedown cases and the notice to send a platform.

export type CaseKind = 'copyright' | 'leak' | 'impersonation' | 'trademark' | 'other'
export type CasePlatform = 'youtube' | 'instagram' | 'tiktok' | 'facebook' | 'x' | 'soundcloud' | 'audiomack' | 'spotify' | 'website' | 'other'
export type CaseStatus = 'open' | 'notice_sent' | 'removed' | 'refused' | 'closed'

export interface TakedownCase {
  id: string
  org_id: string
  title: string
  kind: CaseKind
  platform: CasePlatform
  infringing_url: string | null
  recording_id: string | null
  status: CaseStatus
  notice_sent_at: string | null
  resolved_at: string | null
  notes: string | null
  created_at: string
}

export interface Evidence {
  id: number
  case_id: string
  kind: 'note' | 'link' | 'file'
  note: string | null
  url: string | null
  storage_path: string | null
  file_name: string | null
  file_sha256: string | null
  captured_at: string
  hash: string
}

export interface OrgControls {
  org_id: string
  crisis_on: boolean
  crisis_reason: string | null
  crisis_started_at: string | null
}

export const CASE_COLUMNS = 'id, org_id, title, kind, platform, infringing_url, recording_id, status, notice_sent_at, resolved_at, notes, created_at'
export const EVIDENCE_COLUMNS = 'id, case_id, kind, note, url, storage_path, file_name, file_sha256, captured_at, hash'

export const CASE_KIND_LABELS: Record<CaseKind, string> = {
  copyright: 'Copyright',
  leak: 'Leak',
  impersonation: 'Impersonation',
  trademark: 'Trademark',
  other: 'Other',
}

export const PLATFORM_LABELS: Record<CasePlatform, string> = {
  youtube: 'YouTube',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  facebook: 'Facebook',
  x: 'X',
  soundcloud: 'SoundCloud',
  audiomack: 'Audiomack',
  spotify: 'Spotify',
  website: 'Website',
  other: 'Other',
}

export const CASE_STATUS_LABELS: Record<CaseStatus, string> = {
  open: 'Open',
  notice_sent: 'Notice sent',
  removed: 'Removed',
  refused: 'Refused',
  closed: 'Closed',
}

export interface NoticeInput {
  rightsHolder: string
  contactName: string
  work: string
  infringingUrl: string
  originalUrl?: string | null
  kind: CaseKind
}

/**
 * The text of a takedown notice, with the parts copyright laws (like the US
 * DMCA) ask for. The sworn statements at the end are for the person sending
 * it to read and agree to themselves; Fyba OS never sends it.
 */
export function noticeText(input: NoticeInput): string {
  const what =
    input.kind === 'impersonation'
      ? `an account or page pretending to be ${input.rightsHolder}`
      : input.kind === 'trademark'
        ? `use of the ${input.rightsHolder} name or mark without permission`
        : `the recording and composition "${input.work}", owned or controlled by ${input.rightsHolder}`
  const lines = [
    'Copyright infringement notice',
    '',
    `I represent ${input.rightsHolder}. The material at the address below uses ${what}, without permission.`,
    '',
    `Infringing material: ${input.infringingUrl}`,
  ]
  if (input.originalUrl) lines.push(`Original: ${input.originalUrl}`)
  lines.push(
    '',
    'Please remove or disable access to it.',
    '',
    'I have a good faith belief that this use is not authorised by the rights holder, its agent or the law.',
    'The information in this notice is accurate, and under penalty of perjury, I am authorised to act on behalf of the rights holder.',
    '',
    input.contactName || '[Your name]',
    input.rightsHolder,
  )
  return lines.join('\n')
}

/** "a1b2c3…e9f0" for showing a hash without the full 64 characters. */
export function shortHash(hash: string): string {
  return hash.length > 12 ? `${hash.slice(0, 6)}…${hash.slice(-4)}` : hash
}

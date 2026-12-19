// Phase 8, industry network and radio: row shapes, labels and small helpers.

export type ContactKind = 'dj' | 'radio' | 'press' | 'promoter' | 'playlist' | 'label' | 'artist' | 'other'
export type PackKind = 'dj_pack' | 'radio' | 'promo' | 'acapella'

export interface Contact {
  id: string
  org_id: string
  name: string
  kind: ContactKind
  outlet: string | null
  city: string | null
  country: string | null
  email: string | null
  phone: string | null
  instagram: string | null
  notes: string | null
  source: 'manual' | 'qr'
  event_id: string | null
  consented_at: string | null
  created_at: string
}

export interface NetworkEvent {
  id: string
  org_id: string
  name: string
  happens_on: string | null
  place: string | null
  capture_token: string
  open: boolean
  created_at: string
}

export interface Pack {
  id: string
  org_id: string
  release_id: string | null
  title: string
  kind: PackKind
  note: string | null
  storage_key: string
  created_at: string
}

export interface PackTrack {
  id: string
  pack_id: string
  title: string
  position: number
  duration_seconds: number | null
  file_sha256: string | null
}

export interface PackSend {
  id: string
  pack_id: string
  contact_id: string
  token: string
  mark_code: string
  sent_at: string
  revoked_at: string | null
  opens: number
  downloads: number
  first_download_at: string | null
  last_download_at: string | null
}

export interface PackFile {
  id: string
  send_id: string
  track_id: string
  path: string
}

export const CONTACT_COLUMNS = 'id, org_id, name, kind, outlet, city, country, email, phone, instagram, notes, source, event_id, consented_at, created_at'
export const EVENT_COLUMNS = 'id, org_id, name, happens_on, place, capture_token, open, created_at'
export const PACK_COLUMNS = 'id, org_id, release_id, title, kind, note, storage_key, created_at'
export const PACK_TRACK_COLUMNS = 'id, pack_id, title, position, duration_seconds, file_sha256'
export const PACK_SEND_COLUMNS = 'id, pack_id, contact_id, token, mark_code, sent_at, revoked_at, opens, downloads, first_download_at, last_download_at'
export const PACK_FILE_COLUMNS = 'id, send_id, track_id, path'

export const CONTACT_KIND_LABELS: Record<ContactKind, string> = {
  dj: 'DJ',
  radio: 'Radio',
  press: 'Press',
  promoter: 'Promoter',
  playlist: 'Playlist curator',
  label: 'Label',
  artist: 'Artist',
  other: 'Other',
}

export const PACK_KIND_LABELS: Record<PackKind, string> = {
  dj_pack: 'DJ pack',
  radio: 'Radio service',
  promo: 'Promo',
  acapella: 'Acapella pack',
}

/** Links that open without signing in. */
export function packLink(origin: string, token: string): string {
  return `${origin}/#/p/${token}`
}

export function eventLink(origin: string, token: string): string {
  return `${origin}/#/e/${token}`
}

/** A safe file name from a title: "Hawt Of It (Clean)" -> "hawt-of-it-clean". */
export function fileSlug(title: string): string {
  return (
    title
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'track'
  )
}

/** Hex SHA-256 of a file, to make sure a leak is traced against the same original. */
export async function sha256Hex(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Contacts matching a search across name, outlet, city and handle. */
export function searchContacts(contacts: Contact[], query: string, kind: ContactKind | 'all'): Contact[] {
  const q = query.trim().toLowerCase()
  return contacts.filter(
    (c) =>
      (kind === 'all' || c.kind === kind) &&
      (!q || [c.name, c.outlet, c.city, c.instagram, c.email].some((v) => v?.toLowerCase().includes(q))),
  )
}

/** A short message to send with someone's pack link. */
export function packMessage(contactName: string, packTitle: string, label: string, link: string): string {
  const first = contactName.trim().split(/\s+/)[0] ?? ''
  return `Hi ${first}, here's ${packTitle} from ${label}, just for you: ${link}`
}

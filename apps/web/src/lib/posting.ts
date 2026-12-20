// Phase 4 posting queue and Phase 9 missions: row shapes and caption checks.

export type SocialPlatform = 'instagram' | 'facebook' | 'youtube' | 'x' | 'tiktok' | 'whatsapp_channel' | 'discord'
export type AccountKind = 'own' | 'artist' | 'brand' | 'meme' | 'fan' | 'managed'
export type Monetization = 'not_checked' | 'not_eligible' | 'working_on_it' | 'on'
export type PostStatus = 'draft' | 'approved' | 'publishing' | 'posted' | 'failed' | 'cancelled'

export interface SocialAccount {
  id: string
  org_id: string
  artist_id: string | null
  platform: SocialPlatform
  handle: string
  owner_note: string | null
  connection: 'not_connected' | 'connected' | 'needs_attention'
  kind: AccountKind
  monetization: Monetization
  external_name: string | null
  connected_at: string | null
}

export interface Post {
  id: string
  org_id: string
  artist_id: string | null
  release_id: string | null
  caption: string
  media_url: string | null
  account_ids: string[]
  scheduled_at: string | null
  status: PostStatus
  approved_at: string | null
  posted_at: string | null
  results: Record<string, unknown>
  created_at: string
}

export interface Mission {
  id: string
  org_id: string
  artist_id: string | null
  title: string
  details: string | null
  points: number
  due_at: string | null
  open: boolean
  created_at: string
}

export interface MissionEntry {
  id: string
  mission_id: string
  user_id: string
  proof_url: string | null
  proof_note: string | null
  status: 'submitted' | 'approved' | 'rejected'
  points: number
  created_at: string
}

export const ACCOUNT_COLUMNS = 'id, org_id, artist_id, platform, handle, owner_note, connection, kind, monetization, external_name, connected_at'
export const POST_COLUMNS = 'id, org_id, artist_id, release_id, caption, media_url, account_ids, scheduled_at, status, approved_at, posted_at, results, created_at'
export const MISSION_COLUMNS = 'id, org_id, artist_id, title, details, points, due_at, open, created_at'
export const ENTRY_COLUMNS = 'id, mission_id, user_id, proof_url, proof_note, status, points, created_at'

export const PLATFORM_NAMES: Record<SocialPlatform, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  youtube: 'YouTube',
  x: 'X',
  tiktok: 'TikTok',
  whatsapp_channel: 'WhatsApp Channel',
  discord: 'Discord',
}

export const KIND_LABELS: Record<AccountKind, string> = {
  own: 'Yours',
  artist: 'Artist',
  brand: 'Brand',
  meme: 'Meme page',
  fan: 'Fan page',
  managed: 'You look after it',
}

export const MONETIZATION_LABELS: Record<Monetization, string> = {
  not_checked: 'Not checked',
  not_eligible: 'Not eligible yet',
  working_on_it: 'Working on it',
  on: 'Earning',
}

/** Caption limits per platform (characters). */
export const CAPTION_LIMITS: Record<SocialPlatform, number> = {
  instagram: 2200,
  facebook: 63206,
  youtube: 5000,
  x: 280,
  tiktok: 2200,
  whatsapp_channel: 4096,
  discord: 2000,
}

export const POST_STATUS_LABELS: Record<PostStatus, string> = {
  draft: 'Draft',
  approved: 'Scheduled',
  publishing: 'Posting',
  posted: 'Posted',
  failed: 'Failed',
  cancelled: 'Cancelled',
}

/** Characters as people count them (an emoji is one). */
export function captionLength(text: string): number {
  return [...text].length
}

/** Platforms whose limit the caption goes over, with by how much. */
export function captionProblems(text: string, platforms: SocialPlatform[]): { platform: SocialPlatform; over: number }[] {
  const length = captionLength(text)
  return [...new Set(platforms)]
    .map((platform) => ({ platform, over: length - CAPTION_LIMITS[platform] }))
    .filter((p) => p.over > 0)
}

/** Hashtags in a caption, without repeats: "#Dancehall #dancehall" -> ["#Dancehall"]. */
export function hashtags(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const m of text.matchAll(/#[\p{L}\p{N}_]+/gu)) {
    const key = m[0].toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      out.push(m[0])
    }
  }
  return out
}

// Shared rules for AI video made with Higgsfield (used by the app and the worker).

export const VIDEO_LENGTHS = [5, 10, 15] as const
export type VideoLength = (typeof VIDEO_LENGTHS)[number]
export const VIDEO_SHAPES = ['9:16', '1:1', '16:9'] as const
export type VideoShape = (typeof VIDEO_SHAPES)[number]
export const MAX_VIDEO_PROMPT = 1500

/** Higgsfield's Wan 3.0 endpoints: words only, or start from a picture. */
export const TEXT_TO_VIDEO = 'alibaba/wan-3.0/text-to-video'
export const IMAGE_TO_VIDEO = 'alibaba/wan-3.0/image-to-video'

export type VideoState = 'queued' | 'in_progress' | 'completed' | 'failed' | 'nsfw' | 'canceled'
export const DONE_STATES: readonly VideoState[] = ['completed', 'failed', 'nsfw', 'canceled']

export const VIDEO_IDEAS: readonly string[] = [
  'Night sound system in a Kingston yard, speakers stacked high, crowd dancing in slow motion, warm street lights',
  'Close-up of a selector’s hands on a vinyl record, smoke and coloured lights, handheld camera',
  'Sunset beach in Jamaica, friends dancing in the sand, golden light, phone-camera feel',
  'Funny reaction: a grandmother hears the riddim drop and starts dancing in her kitchen',
]

const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isRequestId(value: unknown): value is string {
  return typeof value === 'string' && REQUEST_ID.test(value)
}

export interface VideoAsk {
  prompt: string
  duration: VideoLength
  aspect_ratio: VideoShape
  image_url?: string
}

/**
 * Checks what the app sent. A start picture may only come from the label's own
 * storage (release artwork), so the worker never forwards a stranger's link.
 */
export function readVideoAsk(raw: unknown, storageOrigin: string): VideoAsk | null {
  if (!raw || typeof raw !== 'object') return null
  const { prompt, duration, aspect_ratio, image_url } = raw as Record<string, unknown>
  if (typeof prompt !== 'string') return null
  const text = prompt.trim()
  if (!text || text.length > MAX_VIDEO_PROMPT) return null
  if (!VIDEO_LENGTHS.includes(duration as VideoLength)) return null
  if (!VIDEO_SHAPES.includes(aspect_ratio as VideoShape)) return null
  const ask: VideoAsk = { prompt: text, duration: duration as VideoLength, aspect_ratio: aspect_ratio as VideoShape }
  if (image_url !== undefined && image_url !== null && image_url !== '') {
    if (typeof image_url !== 'string') return null
    let url: URL
    try {
      url = new URL(image_url)
    } catch {
      return null
    }
    if (url.protocol !== 'https:' || url.origin !== storageOrigin || !url.pathname.startsWith('/storage/v1/object/public/')) return null
    ask.image_url = url.toString()
  }
  return ask
}

/** The body Higgsfield gets. Sound is off: the song goes on in the meme maker. */
export function higgsfieldBody(ask: VideoAsk): { path: string; body: Record<string, unknown> } {
  const body: Record<string, unknown> = {
    prompt: ask.prompt,
    duration: ask.duration,
    aspect_ratio: ask.aspect_ratio,
    resolution: '720p',
    generate_audio: false,
  }
  if (ask.image_url) body.image_url = ask.image_url
  return { path: ask.image_url ? IMAGE_TO_VIDEO : TEXT_TO_VIDEO, body }
}

/** Reads Higgsfield's status answer: state, and the video link once done. */
export function readStatus(raw: unknown): { status: VideoState; url: string | null } | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as { status?: unknown; video?: { url?: unknown }; payload?: { video?: { url?: unknown } } }
  const states: readonly string[] = ['queued', 'in_progress', ...DONE_STATES]
  if (typeof r.status !== 'string' || !states.includes(r.status)) return null
  const link = r.video?.url ?? r.payload?.video?.url
  let url: string | null = null
  if (typeof link === 'string') {
    try {
      if (new URL(link).protocol === 'https:') url = link
    } catch {
      url = null
    }
  }
  return { status: r.status as VideoState, url }
}

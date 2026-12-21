// AI video for TikTok, Reels, Shorts and memes, made with Higgsfield on the
// label's own Higgsfield account (worker secrets HIGGSFIELD_API_KEY_ID and
// HIGGSFIELD_API_KEY_SECRET; each video uses that account's credits).
//   GET  /api/video/setup      { ready } — are keys set? (never the keys)
//   POST /api/video            { prompt, duration, aspect_ratio, image_url? } → { id }
//   GET  /api/video/:id        → { status, ready }
//   GET  /api/video/:id/file   → the finished MP4, from this site so the meme maker can use it
// Only signed-in members of a label may use it. Nothing here posts anywhere.
import { bearerOf, isMember, json } from './agent'
import { higgsfieldBody, isRequestId, readStatus, readVideoAsk } from '../src/lib/video'

export interface VideoEnv {
  SUPABASE_URL: string
  SUPABASE_PUBLISHABLE_KEY: string
  HIGGSFIELD_API_KEY_ID?: string
  HIGGSFIELD_API_KEY_SECRET?: string
}

const API = 'https://api.higgsfield.ai'
const MAX_FILE_BYTES = 200 * 1024 * 1024

function keyOf(env: VideoEnv): string | null {
  return env.HIGGSFIELD_API_KEY_ID && env.HIGGSFIELD_API_KEY_SECRET ? `Key ${env.HIGGSFIELD_API_KEY_ID}:${env.HIGGSFIELD_API_KEY_SECRET}` : null
}

function refused(status: number): string {
  if (status === 401 || status === 403) return 'Higgsfield refused the keys. Check them in Cloudflare.'
  if (status === 402) return 'Your Higgsfield account is out of credits.'
  if (status === 429) return 'Higgsfield is busy. Try again in a minute.'
  if (status === 400 || status === 422) return 'Higgsfield couldn’t use that. Try different words.'
  return `Higgsfield answered with an error (${status}). Try again.`
}

async function status(key: string, id: string) {
  const answer = await fetch(`${API}/requests/${id}/status`, { headers: { authorization: key, accept: 'application/json' } })
  if (!answer.ok) return { error: refused(answer.status), code: answer.status === 404 ? 404 : 502 }
  const read = readStatus(await answer.json().catch(() => null))
  return read ? { read } : { error: 'Higgsfield sent an answer this app can’t read.', code: 502 }
}

export async function handleVideo(request: Request, env: VideoEnv, url: URL): Promise<Response | null> {
  if (!url.pathname.startsWith('/api/video')) return null
  if (url.pathname === '/api/video/setup' && request.method === 'GET') return json({ ready: Boolean(keyOf(env)) })

  const key = keyOf(env)
  if (!key) return json({ error: 'not_set_up' }, 503)
  const token = bearerOf(request)
  if (!token || !(await isMember(env, token))) return json({ error: 'Sign in again first.' }, 401)

  if (url.pathname === '/api/video' && request.method === 'POST') {
    const ask = readVideoAsk(await request.json().catch(() => null), new URL(env.SUPABASE_URL).origin)
    if (!ask) return json({ error: 'Check the words, length and shape.' }, 400)
    const { path, body } = higgsfieldBody(ask)
    const answer = await fetch(`${API}/${path}`, {
      method: 'POST',
      headers: { authorization: key, 'content-type': 'application/json', accept: 'application/json', 'idempotency-key': crypto.randomUUID() },
      body: JSON.stringify(body),
    })
    if (!answer.ok) return json({ error: refused(answer.status) }, 502)
    const made = (await answer.json().catch(() => null)) as { request_id?: unknown } | null
    if (!isRequestId(made?.request_id)) return json({ error: 'Higgsfield sent an answer this app can’t read.' }, 502)
    return json({ id: made.request_id })
  }

  const match = /^\/api\/video\/([^/]+)(\/file)?$/.exec(url.pathname)
  if (!match || request.method !== 'GET' || !isRequestId(match[1])) return json({ error: 'Not found' }, 404)
  const result = await status(key, match[1])
  if ('error' in result) return json({ error: result.error }, result.code)
  const { read } = result

  if (!match[2]) return json({ status: read.status, ready: read.status === 'completed' && read.url !== null })

  if (read.status !== 'completed' || !read.url) return json({ error: 'That video isn’t ready.' }, 409)
  const file = await fetch(read.url)
  if (!file.ok || !file.body) return json({ error: 'The video couldn’t be fetched. Higgsfield keeps videos for 7 days.' }, 502)
  const size = Number(file.headers.get('content-length') ?? '0')
  if (size > MAX_FILE_BYTES) return json({ error: 'That video is too big to bring in.' }, 413)
  return new Response(file.body, {
    headers: {
      'content-type': 'video/mp4',
      'content-disposition': `attachment; filename="fyba-${match[1].slice(0, 8)}.mp4"`,
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}

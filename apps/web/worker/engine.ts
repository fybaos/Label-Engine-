// The engine's schedule. Cloudflare runs scheduled() every ten minutes:
//   1. engine_tick(): each label's morning work and Monday report, done in the
//      database once a day (and once a week) in the label's own time zone.
//   2. Posts a person approved go out at their time, to each account they
//      picked. Nothing else is ever posted, and nothing is sent or paid for.
// The worker proves it may publish with a key made from TOKEN_KEY, the secret
// that already protects the accounts' access; the database knows only its hash.
import { openToken, sealToken, readTokenResponse, graphVersion, type ConnectEnv } from '../src/lib/connect'
import type { SocialPlatform } from '../src/lib/posting'

export interface EngineEnv extends ConnectEnv {
  SUPABASE_URL: string
  SUPABASE_PUBLISHABLE_KEY: string
}

type Fetch = typeof fetch

const enc = new TextEncoder()

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** The worker's publishing key, made from TOKEN_KEY. */
export async function engineKey(tokenKey: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(tokenKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode('fyba-os engine v1')))
}

/** What the database keeps to recognise the key. */
export async function engineKeyHash(tokenKey: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(await engineKey(tokenKey))))
}

async function rpc<T>(env: EngineEnv, fn: string, args: Record<string, unknown>, doFetch: Fetch): Promise<T> {
  const response = await doFetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(args),
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`${fn}: ${text.slice(0, 300) || response.status}`)
  return (text ? JSON.parse(text) : null) as T
}

// ---------------------------------------------------------------------------
// One post, one account
// ---------------------------------------------------------------------------

export interface ClaimedAccount {
  id: string
  platform: SocialPlatform
  external_id: string | null
  token_enc: string | null
  refresh_enc: string | null
  expires_at: string | null
}

export interface ClaimedPost {
  id: string
  org_id: string
  caption: string
  media_url: string | null
  results: Record<string, AccountResult>
  attempts: number
  accounts: ClaimedAccount[]
}

export type AccountResult =
  | { ok: true; id: string; at?: string }
  | { ok: false; error: string; retry: boolean; container?: string }

export type MediaKind = 'image' | 'video' | null

export function mediaKind(url: string | null): MediaKind {
  if (!url) return null
  const path = url.split('?')[0]?.toLowerCase() ?? ''
  if (/\.(jpe?g|png|webp|gif)$/.test(path)) return 'image'
  if (/\.(mp4|mov|m4v|webm)$/.test(path)) return 'video'
  return null
}

/** The caption with the media link added, for places that take text only. */
export function textWithLink(caption: string, media: string | null, limit: number): string {
  const text = media && mediaKind(media) ? `${caption.trim()}\n${media}` : caption.trim()
  return [...text].length > limit ? [...text].slice(0, limit - 1).join('') + '…' : text
}

/** A video title from the caption's first line. */
export function titleFrom(caption: string): string {
  const first = caption.trim().split('\n')[0]?.trim() ?? ''
  const plain = first.replace(/#\S+/g, '').trim() || 'New video'
  return [...plain].slice(0, 100).join('')
}

const fail = (error: string, retry: boolean, container?: string): AccountResult => ({ ok: false, error: error.slice(0, 300), retry, ...(container ? { container } : {}) })
const done = (id: string): AccountResult => ({ ok: true, id, at: new Date().toISOString() })

async function readError(response: Response): Promise<string> {
  const text = await response.text().catch(() => '')
  try {
    const body = JSON.parse(text) as { error?: { message?: string } | string; detail?: string; title?: string; message?: string }
    if (typeof body.error === 'object' && body.error?.message) return body.error.message
    if (typeof body.error === 'string') return body.error
    return body.detail ?? body.message ?? body.title ?? `answered ${response.status}`
  } catch {
    return text.slice(0, 200) || `answered ${response.status}`
  }
}

/** Busy or down on the platform's side: worth trying again later. */
const retryable = (status: number) => status === 429 || status >= 500

async function form(doFetch: Fetch, url: string, fields: Record<string, string>): Promise<Response> {
  return doFetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() })
}

export async function publishTo(
  account: ClaimedAccount,
  token: string,
  post: ClaimedPost,
  env: ConnectEnv,
  doFetch: Fetch,
): Promise<AccountResult> {
  const caption = post.caption ?? ''
  const media = post.media_url
  const kind = mediaKind(media)
  const graph = `https://graph.facebook.com/${graphVersion(env)}`
  switch (account.platform) {
    case 'facebook': {
      if (!account.external_id) return fail('Connect the Facebook Page again', false)
      const base = `${graph}/${account.external_id}`
      const response =
        kind === 'image' ? await form(doFetch, `${base}/photos`, { url: media ?? '', caption, access_token: token })
        : kind === 'video' ? await form(doFetch, `${base}/videos`, { file_url: media ?? '', description: caption, access_token: token })
        : await form(doFetch, `${base}/feed`, { message: textWithLink(caption, media, 60000), access_token: token })
      if (!response.ok) return fail(await readError(response), retryable(response.status))
      const body = (await response.json()) as { id?: string; post_id?: string }
      return done(body.post_id ?? body.id ?? '')
    }
    case 'instagram': {
      if (!account.external_id) return fail('Connect the Instagram account again', false)
      const base = `${graph}/${account.external_id}`
      let container = (post.results[account.id] as { container?: string } | undefined)?.container
      if (!container) {
        if (!kind) return fail('Instagram needs a picture or a video', false)
        const fields: Record<string, string> =
          kind === 'image' ? { image_url: media ?? '', caption, access_token: token }
          : { media_type: 'REELS', video_url: media ?? '', caption, access_token: token }
        const made = await form(doFetch, `${base}/media`, fields)
        if (!made.ok) return fail(await readError(made), retryable(made.status))
        container = ((await made.json()) as { id?: string }).id
        if (!container) return fail('Instagram didn’t take the media', true)
      }
      if (kind === 'video') {
        const check = await doFetch(`${graph}/${container}?fields=status_code&access_token=${encodeURIComponent(token)}`)
        const status = check.ok ? ((await check.json()) as { status_code?: string }).status_code : undefined
        if (status === 'ERROR' || status === 'EXPIRED') return fail('Instagram couldn’t process the video', false)
        if (status !== 'FINISHED') return fail('Instagram is still processing the video', true, container)
      }
      const published = await form(doFetch, `${base}/media_publish`, { creation_id: container, access_token: token })
      if (!published.ok) {
        const why = await readError(published)
        return fail(why, retryable(published.status) || /not ready|not finished/i.test(why), container)
      }
      return done(((await published.json()) as { id?: string }).id ?? '')
    }
    case 'x': {
      const response = await doFetch('https://api.x.com/2/tweets', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ text: textWithLink(caption, media, 280) }),
      })
      if (!response.ok) return fail(await readError(response), retryable(response.status))
      return done(((await response.json()) as { data?: { id?: string } }).data?.id ?? '')
    }
    case 'discord': {
      if (!/^https:\/\/(discord|discordapp)\.com\/api\/webhooks\//.test(token)) return fail('Connect the Discord channel again', false)
      const response = await doFetch(`${token}?wait=true`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content: textWithLink(caption, media, 2000), allowed_mentions: { parse: [] } }),
      })
      if (!response.ok) return fail(await readError(response), retryable(response.status))
      return done(((await response.json().catch(() => ({}))) as { id?: string }).id ?? '')
    }
    case 'youtube': {
      if (kind !== 'video' || !media) return fail('YouTube needs a video', false)
      const file = await doFetch(media)
      if (!file.ok || !file.body) return fail('The video file couldn’t be read', retryable(file.status))
      const length = file.headers.get('content-length')
      if (length && Number(length) > 200 * 1024 * 1024) return fail('The video is over 200 MB. Upload it from YouTube Studio.', false)
      const start = await doFetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json; charset=UTF-8',
          'x-upload-content-type': file.headers.get('content-type') ?? 'video/mp4',
          ...(length ? { 'x-upload-content-length': length } : {}),
        },
        body: JSON.stringify({ snippet: { title: titleFrom(caption), description: caption.slice(0, 5000) }, status: { privacyStatus: 'public' } }),
      })
      const location = start.headers.get('location')
      if (!start.ok || !location) return fail(await readError(start), retryable(start.status))
      const upload = await doFetch(location, { method: 'PUT', headers: { 'content-type': file.headers.get('content-type') ?? 'video/mp4' }, body: await file.arrayBuffer() })
      if (!upload.ok) return fail(await readError(upload), retryable(upload.status))
      return done(((await upload.json()) as { id?: string }).id ?? '')
    }
    case 'tiktok': {
      if (kind !== 'video' || !media) return fail('TikTok needs a video', false)
      const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json; charset=UTF-8' }
      const info = await doFetch('https://open.tiktokapis.com/v2/post/publish/creator_info/query/', { method: 'POST', headers, body: '{}' })
      if (!info.ok) return fail(await readError(info), retryable(info.status))
      const options = ((await info.json()) as { data?: { privacy_level_options?: string[] } }).data?.privacy_level_options ?? []
      const privacy = options.includes('PUBLIC_TO_EVERYONE') ? 'PUBLIC_TO_EVERYONE' : options[0] ?? 'SELF_ONLY'
      const init = await doFetch('https://open.tiktokapis.com/v2/post/publish/video/init/', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          post_info: { title: [...caption].slice(0, 2200).join(''), privacy_level: privacy },
          source_info: { source: 'PULL_FROM_URL', video_url: media },
        }),
      })
      const body = (await init.json().catch(() => ({}))) as { data?: { publish_id?: string }; error?: { code?: string; message?: string } }
      if (!init.ok || (body.error?.code && body.error.code !== 'ok')) {
        return fail(body.error?.message || `TikTok answered ${init.status}`, retryable(init.status))
      }
      return done(body.data?.publish_id ?? '')
    }
    case 'whatsapp_channel':
      return fail('WhatsApp Channels can’t take posts from apps. Post it from your phone.', false)
    default:
      return fail('This kind of account can’t take posts yet', false)
  }
}

// ---------------------------------------------------------------------------
// Access that runs out: renew it before posting
// ---------------------------------------------------------------------------

async function renew(account: ClaimedAccount, refresh: string, env: EngineEnv, doFetch: Fetch): Promise<{ access: string; refresh: string | null; expiresAt: string | null } | null> {
  const now = new Date()
  let response: Response
  switch (account.platform) {
    case 'youtube':
      response = await form(doFetch, 'https://oauth2.googleapis.com/token', {
        client_id: env.GOOGLE_CLIENT_ID ?? '', client_secret: env.GOOGLE_CLIENT_SECRET ?? '', refresh_token: refresh, grant_type: 'refresh_token',
      })
      break
    case 'x':
      response = await doFetch('https://api.x.com/2/oauth2/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: `Basic ${btoa(`${env.X_CLIENT_ID ?? ''}:${env.X_CLIENT_SECRET ?? ''}`)}` },
        body: new URLSearchParams({ refresh_token: refresh, grant_type: 'refresh_token', client_id: env.X_CLIENT_ID ?? '' }).toString(),
      })
      break
    case 'tiktok':
      response = await form(doFetch, 'https://open.tiktokapis.com/v2/oauth/token/', {
        client_key: env.TIKTOK_CLIENT_KEY ?? '', client_secret: env.TIKTOK_CLIENT_SECRET ?? '', refresh_token: refresh, grant_type: 'refresh_token',
      })
      break
    default:
      return null
  }
  if (!response.ok) return null
  const tokens = readTokenResponse(await response.json(), now)
  return { access: tokens.access, refresh: tokens.refresh, expiresAt: tokens.expiresAt }
}

// ---------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------

export interface EngineRun {
  tick: unknown
  posts: { id: string; status: string }[]
  error?: string
}

export async function runEngine(env: EngineEnv, doFetch: Fetch = fetch): Promise<EngineRun> {
  const run: EngineRun = { tick: null, posts: [] }
  try {
    run.tick = await rpc(env, 'engine_tick', {}, doFetch)
  } catch (error) {
    run.error = error instanceof Error ? error.message : String(error)
  }

  const secret = env.TOKEN_KEY?.trim()
  if (!secret) return run  // no accounts can be connected yet, so nothing to post
  const key = await engineKey(secret)
  let claimed: ClaimedPost[] = []
  try {
    claimed = (await rpc<ClaimedPost[]>(env, 'engine_claim_posts', { p_key: key, p_limit: 10 }, doFetch)) ?? []
  } catch (error) {
    run.error = error instanceof Error ? error.message : String(error)
    return run
  }

  for (const post of claimed) {
    const results: Record<string, AccountResult> = {}
    for (const account of post.accounts) {
      if (post.results?.[account.id]?.ok) continue  // went out on an earlier try
      try {
        if (!account.token_enc) {
          results[account.id] = fail('This account isn’t connected. Connect it in Content.', false)
          continue
        }
        let token = await openToken(secret, account.token_enc)
        if (account.expires_at && new Date(account.expires_at).getTime() < Date.now() + 120_000) {
          const fresh = account.refresh_enc ? await renew(account, await openToken(secret, account.refresh_enc), env, doFetch) : null
          if (!fresh) {
            results[account.id] = fail('The sign-in for this account ran out. Connect it again in Content.', false)
            continue
          }
          token = fresh.access
          await rpc(env, 'engine_save_token', {
            p_key: key,
            p_account: account.id,
            p_token_enc: await sealToken(secret, fresh.access),
            p_refresh_enc: fresh.refresh ? await sealToken(secret, fresh.refresh) : null,
            p_expires_at: fresh.expiresAt,
          }, doFetch)
        }
        results[account.id] = await publishTo(account, token, post, env, doFetch)
      } catch (error) {
        results[account.id] = fail(error instanceof Error ? error.message : 'Something went wrong', true)
      }
    }
    const all = post.accounts.map((a) => results[a.id] ?? post.results?.[a.id])
    const ok = all.length > 0 && all.every((r) => r?.ok)
    const retry = !ok && all.some((r) => r && !r.ok && r.retry)
    try {
      const status = await rpc<string>(env, 'engine_post_result', { p_key: key, p_post: post.id, p_results: results, p_ok: ok, p_retry: retry }, doFetch)
      run.posts.push({ id: post.id, status })
    } catch (error) {
      run.posts.push({ id: post.id, status: `not recorded: ${error instanceof Error ? error.message : String(error)}` })
    }
  }
  return run
}

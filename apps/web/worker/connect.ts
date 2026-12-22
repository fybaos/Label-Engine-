// Account sign-ins, email blasts and the fan's unsubscribe link.
//   GET  /api/connect/setup            which platforms are set up (no secrets)
//   POST /api/connect/start            { account } with the person's session; answers { url }
//   GET  /connect/callback/<platform>  where the platform sends them back
//   POST /api/blast/send               { blast } with the person's session
//   GET  /u/<token>                    the fan's unsubscribe page; POST does it
import {
  PROVIDER_FOR,
  authorizeUrl,
  backToApp,
  connectSetup,
  graphVersion,
  pkceFor,
  providerReady,
  readTokenResponse,
  redirectUri,
  sealToken,
  scopesFor,
  type ConnectEnv,
  type TokenSet,
} from '../src/lib/connect'
import { blastText, unsubscribePage } from '../src/lib/blast'
import type { SocialPlatform } from '../src/lib/posting'
import { engineKeyHash } from './engine'

export interface ApiEnv extends ConnectEnv {
  SUPABASE_URL: string
  SUPABASE_PUBLISHABLE_KEY: string
}

const PLATFORMS: SocialPlatform[] = ['instagram', 'facebook', 'youtube', 'x', 'tiktok', 'discord', 'whatsapp_channel']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  })
}

function htmlPage(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' },
  })
}

/** Call Supabase's REST API, as the signed-in person (bearer) or signed out. */
async function rest<T>(env: ApiEnv, path: string, init: { method?: string; body?: unknown; bearer?: string | null } = {}): Promise<T> {
  const headers: Record<string, string> = {
    apikey: env.SUPABASE_PUBLISHABLE_KEY,
    'content-type': 'application/json',
    accept: 'application/json',
  }
  if (init.bearer) headers.authorization = `Bearer ${init.bearer}`
  const response = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  const text = await response.text()
  if (!response.ok) {
    let message = `The database answered ${response.status}`
    try {
      const parsed = JSON.parse(text) as { message?: string }
      if (parsed.message) message = parsed.message
    } catch {
      // keep the status message
    }
    throw new Error(message)
  }
  return (text ? JSON.parse(text) : null) as T
}

function bearerOf(request: Request): string | null {
  const header = request.headers.get('authorization') ?? ''
  const match = /^Bearer\s+([A-Za-z0-9._~+/=-]{20,4000})$/.exec(header)
  return match?.[1] ?? null
}

async function startConnect(request: Request, env: ApiEnv, url: URL): Promise<Response> {
  const bearer = bearerOf(request)
  if (!bearer) return json({ error: 'Sign in first.' }, 401)
  let account = ''
  try {
    account = String(((await request.json()) as { account?: unknown }).account ?? '')
  } catch {
    return json({ error: 'Pick an account.' }, 400)
  }
  if (!UUID.test(account)) return json({ error: 'Pick an account.' }, 400)
  try {
    const found = await rest<{ platform: SocialPlatform }[]>(env, `social_accounts?id=eq.${account}&select=platform`, { bearer })
    const platform = found[0]?.platform
    if (!platform) return json({ error: 'That account isn’t on your label.' }, 404)
    const provider = PROVIDER_FOR[platform]
    if (!provider) return json({ error: 'WhatsApp Channels have no sign-in for apps. Post to them from your phone.' }, 400)
    if (!providerReady(env, provider)) return json({ error: 'not_set_up' }, 409)
    const state = await rest<string>(env, 'rpc/connect_begin', { method: 'POST', body: { p_account: account }, bearer })
    const challenge = platform === 'x' ? (await pkceFor(env.TOKEN_KEY ?? '', state)).challenge : null
    return json({ url: authorizeUrl(env, platform, url.origin, state, challenge) })
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'That didn’t work.' }, 400)
  }
}

async function postForm(endpoint: string, form: Record<string, string>, headers: Record<string, string> = {}): Promise<unknown> {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json', ...headers },
    body: new URLSearchParams(form).toString(),
  })
  const body = (await response.json().catch(() => ({}))) as unknown
  if (!response.ok) {
    const b = body as { error_description?: string; error?: unknown; message?: string }
    throw new Error(b.error_description ?? b.message ?? (typeof b.error === 'string' ? b.error : `sign-in answered ${response.status}`))
  }
  return body
}

async function getJson(endpoint: string, token: string): Promise<Record<string, unknown>> {
  const response = await fetch(endpoint, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' } })
  if (!response.ok) throw new Error(`the platform answered ${response.status}`)
  return (await response.json()) as Record<string, unknown>
}

/** Trade the code for access, then ask the platform who the account is. */
async function exchange(env: ApiEnv, platform: SocialPlatform, code: string, origin: string, state: string): Promise<{ tokens: TokenSet; id: string; name: string }> {
  const redirect = redirectUri(origin, platform)
  const now = new Date()
  switch (PROVIDER_FOR[platform]) {
    case 'meta': {
      const v = graphVersion(env)
      const short = readTokenResponse(
        await postForm(`https://graph.facebook.com/${v}/oauth/access_token`, {
          client_id: env.META_APP_ID ?? '', client_secret: env.META_APP_SECRET ?? '', redirect_uri: redirect, code,
        }),
        now,
      )
      // Trade the short sign-in for a long one, so the Page access it gives doesn't run out.
      let user = short
      try {
        user = readTokenResponse(
          await postForm(`https://graph.facebook.com/${v}/oauth/access_token`, {
            grant_type: 'fb_exchange_token', client_id: env.META_APP_ID ?? '', client_secret: env.META_APP_SECRET ?? '', fb_exchange_token: short.access,
          }),
          now,
        )
      } catch {
        // keep the short one; posting still works until it runs out
      }
      const pages = await getJson(`https://graph.facebook.com/${v}/me/accounts?fields=id,name,access_token,instagram_business_account{id,username}`, user.access)
      const list = (pages.data as { id: string; name?: string; access_token?: string; instagram_business_account?: { id: string; username?: string } }[] | undefined) ?? []
      const pageTokens = (token: string | undefined): TokenSet => ({ access: token || user.access, refresh: null, expiresAt: token ? null : user.expiresAt, scopes: user.scopes })
      if (platform === 'instagram') {
        const page = list.find((p) => p.instagram_business_account)
        const ig = page?.instagram_business_account
        if (!page || !ig) throw new Error('No Professional Instagram account is linked to a Facebook Page you manage')
        return { tokens: pageTokens(page.access_token), id: ig.id, name: ig.username ?? ig.id }
      }
      const page = list[0]
      if (!page) throw new Error('That Facebook account manages no Page. Posts go to a Page.')
      return { tokens: pageTokens(page.access_token), id: page.id, name: page.name ?? page.id }
    }
    case 'google': {
      const tokens = readTokenResponse(
        await postForm('https://oauth2.googleapis.com/token', {
          client_id: env.GOOGLE_CLIENT_ID ?? '', client_secret: env.GOOGLE_CLIENT_SECRET ?? '', redirect_uri: redirect, code,
          grant_type: 'authorization_code',
        }),
        now,
      )
      const channels = await getJson('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', tokens.access)
      const first = (channels.items as { id: string; snippet?: { title?: string } }[] | undefined)?.[0]
      if (!first) throw new Error('That Google account has no YouTube channel')
      return { tokens, id: first.id, name: first.snippet?.title ?? first.id }
    }
    case 'x': {
      const { verifier } = await pkceFor(env.TOKEN_KEY ?? '', state)
      const basic = btoa(`${env.X_CLIENT_ID ?? ''}:${env.X_CLIENT_SECRET ?? ''}`)
      const tokens = readTokenResponse(
        await postForm(
          'https://api.x.com/2/oauth2/token',
          { code, grant_type: 'authorization_code', redirect_uri: redirect, code_verifier: verifier, client_id: env.X_CLIENT_ID ?? '' },
          { authorization: `Basic ${basic}` },
        ),
        now,
      )
      const me = await getJson('https://api.x.com/2/users/me', tokens.access)
      const data = (me.data ?? {}) as { id?: string; username?: string }
      return { tokens, id: data.id ?? '', name: data.username ?? '' }
    }
    case 'tiktok': {
      const tokens = readTokenResponse(
        await postForm('https://open.tiktokapis.com/v2/oauth/token/', {
          client_key: env.TIKTOK_CLIENT_KEY ?? '', client_secret: env.TIKTOK_CLIENT_SECRET ?? '', code,
          grant_type: 'authorization_code', redirect_uri: redirect,
        }),
        now,
      )
      const info = await getJson('https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name', tokens.access)
      const user = ((info.data ?? {}) as { user?: { open_id?: string; display_name?: string } }).user ?? {}
      return { tokens, id: user.open_id ?? '', name: user.display_name ?? '' }
    }
    case 'discord': {
      const raw = (await postForm('https://discord.com/api/oauth2/token', {
        client_id: env.DISCORD_CLIENT_ID ?? '', client_secret: env.DISCORD_CLIENT_SECRET ?? '', grant_type: 'authorization_code', code,
        redirect_uri: redirect,
      })) as { webhook?: { name?: string; channel_id?: string } }
      const tokens = readTokenResponse(raw, now)
      return { tokens: { ...tokens, refresh: null, expiresAt: null }, id: raw.webhook?.channel_id ?? '', name: raw.webhook?.name ?? 'Discord channel' }
    }
    default:
      throw new Error('This account has no sign-in for apps')
  }
}

async function finishConnect(env: ApiEnv, url: URL, platform: SocialPlatform): Promise<Response> {
  const go = (ok: boolean, message?: string) => Response.redirect(backToApp(url.origin, { platform, ok, message }), 303)
  const state = url.searchParams.get('state') ?? ''
  const code = url.searchParams.get('code') ?? ''
  if (url.searchParams.get('error')) return go(false, 'The sign-in was cancelled')
  const provider = PROVIDER_FOR[platform]
  if (!provider || !providerReady(env, provider) || !state || !code || state.length > 200 || code.length > 2000) {
    return go(false, 'That sign-in can’t be finished')
  }
  try {
    const { tokens, id, name } = await exchange(env, platform, code, url.origin, state)
    const key = env.TOKEN_KEY ?? ''
    await rest(env, 'rpc/connect_finish', {
      method: 'POST',
      body: {
        p_state: state,
        p_platform: platform,
        p_external_id: id,
        p_external_name: name,
        p_token_enc: await sealToken(key, tokens.access),
        p_refresh_enc: tokens.refresh ? await sealToken(key, tokens.refresh) : null,
        p_expires_at: tokens.expiresAt,
        p_scopes: tokens.scopes ?? scopesFor(platform),
        // Lets the engine post this label's approved posts.
        p_engine_hash: key ? await engineKeyHash(key) : null,
      },
    })
    return go(true)
  } catch (error) {
    return go(false, error instanceof Error ? error.message : 'That didn’t work')
  }
}

interface Recipient {
  email: string
  name: string | null
  unsub_token: string
  artist_name: string
}

async function sendBlast(request: Request, env: ApiEnv, url: URL): Promise<Response> {
  const bearer = bearerOf(request)
  if (!bearer) return json({ error: 'Sign in first.' }, 401)
  if (!env.RESEND_API_KEY?.trim() || !env.BLAST_FROM?.trim()) return json({ error: 'not_set_up' }, 409)
  let blast = ''
  try {
    blast = String(((await request.json()) as { blast?: unknown }).blast ?? '')
  } catch {
    return json({ error: 'Pick a blast.' }, 400)
  }
  if (!UUID.test(blast)) return json({ error: 'Pick a blast.' }, 400)

  let message: { subject: string; body: string }
  let recipients: Recipient[]
  try {
    const found = await rest<{ subject: string; body: string }[]>(env, `fan_blasts?id=eq.${blast}&select=subject,body`, { bearer })
    if (!found[0]) return json({ error: 'That blast isn’t yours to send.' }, 404)
    message = found[0]
    recipients = await rest<Recipient[]>(env, 'rpc/blast_claim', { method: 'POST', body: { p_blast: blast }, bearer })
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'That didn’t work.' }, 400)
  }

  let sent = 0
  let failed = 0
  let lastError: string | null = null
  for (let i = 0; i < recipients.length; i += 100) {
    const batch = recipients.slice(i, i + 100).map((r) => {
      const unsubscribe = `${url.origin}/u/${r.unsub_token}`
      return {
        from: env.BLAST_FROM,
        to: [r.email],
        subject: message.subject,
        text: blastText(message.body, r.name, r.artist_name, unsubscribe),
        headers: { 'List-Unsubscribe': `<${unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
      }
    })
    try {
      const response = await fetch('https://api.resend.com/emails/batch', {
        method: 'POST',
        headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify(batch),
      })
      if (response.ok) sent += batch.length
      else {
        failed += batch.length
        lastError = `The email service answered ${response.status}`
      }
    } catch {
      failed += batch.length
      lastError = 'The email service couldn’t be reached'
    }
  }
  try {
    await rest(env, 'rpc/blast_finish', { method: 'POST', body: { p_blast: blast, p_sent: sent, p_failed: failed, p_error: lastError }, bearer })
  } catch {
    // the counts are still returned below
  }
  return json({ sent, failed, error: lastError })
}

async function unsubscribe(request: Request, env: ApiEnv, token: string): Promise<Response> {
  if (request.method === 'POST') {
    try {
      const artist = await rest<string | null>(env, 'rpc/fan_unsubscribe', { method: 'POST', body: { p_token: token } })
      return htmlPage(unsubscribePage({ state: artist ? 'done' : 'unknown', artist }))
    } catch {
      return htmlPage(unsubscribePage({ state: 'error', artist: null }), 503)
    }
  }
  // A page with a button, so mail scanners that open links don't unsubscribe anyone.
  return htmlPage(unsubscribePage({ state: 'ask', artist: null }))
}

/** Answers the routes above, or null for anything else. */
export async function handleApi(request: Request, env: ApiEnv, url: URL): Promise<Response | null> {
  const path = url.pathname
  if (path === '/api/connect/setup' && request.method === 'GET') return json(connectSetup(env))
  if (path === '/api/connect/start' && request.method === 'POST') return startConnect(request, env, url)
  if (path === '/api/blast/send' && request.method === 'POST') return sendBlast(request, env, url)
  const callback = /^\/connect\/callback\/([a-z_]+)$/.exec(path)
  if (callback && request.method === 'GET') {
    const platform = callback[1] as SocialPlatform
    if (!PLATFORMS.includes(platform)) return null
    return finishConnect(env, url, platform)
  }
  const token = /^\/u\/([0-9a-f-]{36})$/i.exec(path)?.[1]
  if (token && UUID.test(token)) return unsubscribe(request, env, token.toLowerCase())
  if (path.startsWith('/api/')) return json({ error: 'Not found' }, 404)
  return null
}

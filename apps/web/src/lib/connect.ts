// Connecting accounts through each platform's own sign-in (OAuth). Shared by
// the worker, which runs the sign-in, and the app, which shows the buttons.
// No password ever passes through Fyba OS: the platform asks the person, and
// hands back access that the worker encrypts before the database keeps it.
import type { SocialPlatform } from './posting'

export type ConnectProvider = 'meta' | 'google' | 'x' | 'tiktok' | 'discord'

export interface ConnectEnv {
  TOKEN_KEY?: string
  META_APP_ID?: string
  META_APP_SECRET?: string
  META_GRAPH_VERSION?: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  X_CLIENT_ID?: string
  X_CLIENT_SECRET?: string
  TIKTOK_CLIENT_KEY?: string
  TIKTOK_CLIENT_SECRET?: string
  DISCORD_CLIENT_ID?: string
  DISCORD_CLIENT_SECRET?: string
  RESEND_API_KEY?: string
  BLAST_FROM?: string
}

export const PROVIDER_FOR: Record<SocialPlatform, ConnectProvider | null> = {
  instagram: 'meta',
  facebook: 'meta',
  youtube: 'google',
  x: 'x',
  tiktok: 'tiktok',
  discord: 'discord',
  whatsapp_channel: null,
}

/** What the label sets up once, per provider, so Connect works. Shown in the app. */
export const PROVIDER_SETUP: Record<ConnectProvider, { name: string; where: string; secrets: [string, string] }> = {
  meta: { name: 'Meta (Instagram and Facebook)', where: 'developers.facebook.com, a Business app with Facebook Login for Business', secrets: ['META_APP_ID', 'META_APP_SECRET'] },
  google: { name: 'Google (YouTube)', where: 'console.cloud.google.com, YouTube Data API on and an OAuth web client', secrets: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'] },
  x: { name: 'X', where: 'developer.x.com, an app with OAuth 2.0 turned on', secrets: ['X_CLIENT_ID', 'X_CLIENT_SECRET'] },
  tiktok: { name: 'TikTok', where: 'developers.tiktok.com, an app with Login Kit and Content Posting', secrets: ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET'] },
  discord: { name: 'Discord', where: 'discord.com/developers, an application with OAuth2', secrets: ['DISCORD_CLIENT_ID', 'DISCORD_CLIENT_SECRET'] },
}

export function providerReady(env: ConnectEnv, provider: ConnectProvider): boolean {
  const [id, secret] = PROVIDER_SETUP[provider].secrets
  const e = env as Record<string, string | undefined>
  return Boolean(env.TOKEN_KEY?.trim() && e[id]?.trim() && e[secret]?.trim())
}

export interface ConnectSetup {
  platforms: Record<SocialPlatform, boolean>
  email: boolean
}

export function connectSetup(env: ConnectEnv): ConnectSetup {
  const platforms = {} as Record<SocialPlatform, boolean>
  for (const [platform, provider] of Object.entries(PROVIDER_FOR) as [SocialPlatform, ConnectProvider | null][]) {
    platforms[platform] = provider ? providerReady(env, provider) : false
  }
  return { platforms, email: Boolean(env.RESEND_API_KEY?.trim() && env.BLAST_FROM?.trim()) }
}

export function graphVersion(env: ConnectEnv): string {
  const v = env.META_GRAPH_VERSION?.trim()
  return v && /^v\d+\.\d+$/.test(v) ? v : 'v23.0'
}

const SCOPES: Record<SocialPlatform, string> = {
  instagram: 'instagram_basic,instagram_content_publish,instagram_manage_comments,instagram_manage_messages,pages_show_list,pages_read_engagement,business_management',
  facebook: 'pages_show_list,pages_read_engagement,pages_manage_posts',
  youtube: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly',
  x: 'tweet.read tweet.write users.read media.write offline.access',
  tiktok: 'user.info.basic,video.publish,video.upload',
  discord: 'identify webhook.incoming',
  whatsapp_channel: '',
}

export function scopesFor(platform: SocialPlatform): string {
  return SCOPES[platform]
}

export function redirectUri(origin: string, platform: SocialPlatform): string {
  return `${origin.replace(/\/$/, '')}/connect/callback/${platform}`
}

/** The platform's sign-in page for this account. X also needs the PKCE challenge. */
export function authorizeUrl(
  env: ConnectEnv,
  platform: SocialPlatform,
  origin: string,
  state: string,
  codeChallenge: string | null,
): string {
  const redirect = redirectUri(origin, platform)
  const provider = PROVIDER_FOR[platform]
  let base: string
  const params = new URLSearchParams()
  switch (provider) {
    case 'meta':
      base = `https://www.facebook.com/${graphVersion(env)}/dialog/oauth`
      params.set('client_id', env.META_APP_ID ?? '')
      params.set('redirect_uri', redirect)
      params.set('scope', SCOPES[platform])
      params.set('response_type', 'code')
      break
    case 'google':
      base = 'https://accounts.google.com/o/oauth2/v2/auth'
      params.set('client_id', env.GOOGLE_CLIENT_ID ?? '')
      params.set('redirect_uri', redirect)
      params.set('scope', SCOPES[platform])
      params.set('response_type', 'code')
      params.set('access_type', 'offline')
      params.set('prompt', 'consent')
      params.set('include_granted_scopes', 'true')
      break
    case 'x':
      base = 'https://x.com/i/oauth2/authorize'
      params.set('client_id', env.X_CLIENT_ID ?? '')
      params.set('redirect_uri', redirect)
      params.set('scope', SCOPES[platform])
      params.set('response_type', 'code')
      params.set('code_challenge', codeChallenge ?? '')
      params.set('code_challenge_method', 'S256')
      break
    case 'tiktok':
      base = 'https://www.tiktok.com/v2/auth/authorize/'
      params.set('client_key', env.TIKTOK_CLIENT_KEY ?? '')
      params.set('redirect_uri', redirect)
      params.set('scope', SCOPES[platform])
      params.set('response_type', 'code')
      break
    case 'discord':
      base = 'https://discord.com/oauth2/authorize'
      params.set('client_id', env.DISCORD_CLIENT_ID ?? '')
      params.set('redirect_uri', redirect)
      params.set('scope', SCOPES[platform])
      params.set('response_type', 'code')
      params.set('prompt', 'consent')
      break
    default:
      throw new Error('This account has no sign-in for apps')
  }
  params.set('state', state)
  return `${base}?${params.toString()}`
}

export interface TokenSet {
  access: string
  refresh: string | null
  expiresAt: string | null
  scopes: string | null
}

/** Read a token endpoint's answer, whichever platform it came from. */
export function readTokenResponse(body: unknown, now: Date): TokenSet {
  const b = (body ?? {}) as Record<string, unknown>
  const inner = (b.data && typeof b.data === 'object' ? b.data : b) as Record<string, unknown>
  const webhook = inner.webhook as { url?: unknown } | undefined
  // Discord: the access that matters for missions is the channel webhook it creates.
  const access = typeof webhook?.url === 'string' ? webhook.url : inner.access_token
  if (typeof access !== 'string' || !access) {
    const message = typeof b.error_description === 'string' ? b.error_description : typeof b.error === 'string' ? b.error : 'no access was given'
    throw new Error(message)
  }
  const expiresIn = Number(inner.expires_in)
  return {
    access,
    refresh: typeof inner.refresh_token === 'string' ? inner.refresh_token : null,
    expiresAt: Number.isFinite(expiresIn) && expiresIn > 0 ? new Date(now.getTime() + expiresIn * 1000).toISOString() : null,
    scopes: typeof inner.scope === 'string' ? inner.scope : null,
  }
}

// ---------------------------------------------------------------------------
// Small crypto helpers (Web Crypto, so they run in the worker and in tests)
// ---------------------------------------------------------------------------

export function base64url(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let s = ''
  for (const b of arr) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
  const s = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4))
  const out = new Uint8Array(new ArrayBuffer(s.length))
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

const enc = new TextEncoder()

async function aesKey(secret: string): Promise<CryptoKey> {
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(`fyba-tokens:${secret}`))
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

export async function sealToken(secret: string, plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(secret), enc.encode(plain))
  return `v1.${base64url(iv)}.${base64url(ct)}`
}

export async function openToken(secret: string, sealed: string): Promise<string> {
  const [v, iv, ct] = sealed.split('.')
  if (v !== 'v1' || !iv || !ct) throw new Error('Not a sealed token')
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64url(iv) },
    await aesKey(secret),
    fromBase64url(ct),
  )
  return new TextDecoder().decode(plain)
}

/** X needs PKCE. The verifier is derived from the state, so nothing extra is stored. */
export async function pkceFor(secret: string, state: string): Promise<{ verifier: string; challenge: string }> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const verifier = base64url(await crypto.subtle.sign('HMAC', key, enc.encode(`pkce:${state}`)))
  const challenge = base64url(await crypto.subtle.digest('SHA-256', enc.encode(verifier)))
  return { verifier, challenge }
}

/** Where the app lands after a sign-in, with a short note to show. */
export function backToApp(origin: string, result: { platform: SocialPlatform; ok: boolean; message?: string }): string {
  const params = new URLSearchParams(result.ok ? { connected: result.platform } : { connect_error: result.platform, why: (result.message ?? '').slice(0, 160) })
  return `${origin.replace(/\/$/, '')}/?${params.toString()}#/posts`
}

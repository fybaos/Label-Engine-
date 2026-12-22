// The Fyba OS worker. Everything is the static app, except smart links:
//   GET  /l/<slug>               the page (also what WhatsApp, Instagram and X read for previews)
//   GET  /l/<slug>/go/<platform> counts the click, then sends the fan to that platform
//   POST /l/<slug>/join          adds a fan to the artist's mailing list
// It talks to Supabase with the public key only, through the functions
// signed-out visitors are allowed to run. worker/engine.ts runs the schedule;
// worker/connect.ts adds account
// sign-ins, email blasts and the fan's unsubscribe link.
import {
  isBot,
  parseLinkPath,
  referrerHost,
  renderNotFound,
  renderSmartLinkPage,
  visitorFrom,
  type LinkRoute,
  type SmartLink,
} from '../src/lib/smartlink'
import { handleApi, type ApiEnv } from './connect'
import { handleAgent, type AgentEnv } from './agent'
import { handleVideo, type VideoEnv } from './video'
import { runEngine } from './engine'

export interface Env extends ApiEnv, AgentEnv, VideoEnv {
  ASSETS: { fetch(request: Request): Promise<Response> }
  SUPABASE_URL: string
  SUPABASE_PUBLISHABLE_KEY: string
}

export interface Ctx {
  waitUntil(promise: Promise<unknown>): void
}

type CfRequest = Request & { cf?: { country?: string; city?: string } }

async function rpc<T>(env: Env, fn: string, args: Record<string, unknown>): Promise<T> {
  const response = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(args),
  })
  if (!response.ok) throw new Error(`${fn} answered ${response.status}`)
  const text = await response.text()
  return (text ? JSON.parse(text) : null) as T
}

function randomId(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function html(body: string, status: number, cookie: string | null): Response {
  const headers = new Headers({
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'x-content-type-options': 'nosniff',
  })
  if (cookie) headers.append('set-cookie', cookie)
  return new Response(body, { status, headers })
}

function redirect(location: string, status: 302 | 303, cookie: string | null): Response {
  const headers = new Headers({ location, 'cache-control': 'no-store' })
  if (cookie) headers.append('set-cookie', cookie)
  return new Response(null, { status, headers })
}

export async function handleLink(request: CfRequest, env: Env, ctx: Ctx, url: URL, route: LinkRoute): Promise<Response> {
  const { visitor, setCookie } = visitorFrom(request.headers.get('cookie'), randomId)
  const bot = isBot(request.headers.get('user-agent'))
  const country = request.cf?.country ?? null
  const city = request.cf?.city ?? null
  const record = (kind: 'view' | 'click', platform: string | null, referrer: string | null) => {
    if (bot) return
    ctx.waitUntil(
      rpc(env, 'record_link_event', {
        p_slug: route.slug,
        p_kind: kind,
        p_platform: platform,
        p_country: country,
        p_city: city,
        p_referrer: referrer,
        p_visitor: visitor,
      }).catch(() => undefined),
    )
  }

  if (route.kind === 'join') {
    if (request.method !== 'POST') return redirect(`/l/${route.slug}`, 303, setCookie)
    let email = ''
    try {
      const form = await request.formData()
      email = String(form.get('email') ?? '').slice(0, 254)
    } catch {
      return redirect(`/l/${route.slug}?error=email`, 303, setCookie)
    }
    try {
      await rpc(env, 'join_list', { p_slug: route.slug, p_email: email, p_country: country, p_visitor: visitor })
      return redirect(`/l/${route.slug}?joined=1`, 303, setCookie)
    } catch {
      return redirect(`/l/${route.slug}?error=email`, 303, setCookie)
    }
  }

  let link: SmartLink | null
  try {
    link = await rpc<SmartLink | null>(env, 'smart_link', { p_slug: route.slug })
  } catch {
    return html(renderNotFound(), 503, setCookie)
  }
  if (!link) return html(renderNotFound(), 404, setCookie)

  if (route.kind === 'go') {
    const target = link.links.find((l) => l.platform === route.platform)
    if (!target) return redirect(`/l/${link.slug}`, 302, setCookie)
    record('click', target.platform, null)
    return redirect(target.url, 302, setCookie)
  }

  if (request.method === 'GET') record('view', null, referrerHost(request.headers.get('referer'), url.hostname))
  const state = url.searchParams.get('joined') ? 'joined' : url.searchParams.get('error') ? 'error' : null
  const page = renderSmartLinkPage({ link, supabaseUrl: env.SUPABASE_URL, pageUrl: `${url.origin}/l/${link.slug}`, state })
  return html(page, 200, setCookie)
}

export default {
  async fetch(request: Request, env: Env, ctx: Ctx): Promise<Response> {
    const url = new URL(request.url)
    const route = parseLinkPath(url.pathname)
    if (!route) {
      const agent = await handleAgent(request, env, url)
      if (agent) return agent
      const video = await handleVideo(request, env, url)
      if (video) return video
      const api = await handleApi(request, env, url)
      if (api) return api
      const asset = await env.ASSETS.fetch(request)
      return url.pathname.startsWith('/assets/') ? missingAssetAs404(asset) : asset
    }
    return handleLink(request as CfRequest, env, ctx, url, route)
  },

  // The engine: Cloudflare runs this every ten minutes (wrangler.jsonc, triggers).
  async scheduled(_event: unknown, env: Env, ctx: Ctx): Promise<void> {
    ctx.waitUntil(
      runEngine(env).then((run) => {
        if (run.error || run.posts.length) console.log('engine', JSON.stringify(run))
      }),
    )
  },
}

/**
 * A build file that no longer exists (an older build's screen, asked for by a
 * page opened before a deploy) must be a 404, not the app's page: the app
 * then reloads itself into the new build instead of failing on HTML.
 */
export function missingAssetAs404(response: Response): Response {
  const type = response.headers.get('content-type') ?? ''
  if (response.ok && type.includes('text/html')) {
    return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } })
  }
  return response
}

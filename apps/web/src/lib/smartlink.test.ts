import { afterEach, describe, expect, it, vi } from 'vitest'
import worker, { handleLink, type Ctx, type Env } from '../../worker/index'
import { platformFromUrl } from './platforms'
import {
  artworkUrl,
  isBot,
  outDate,
  parseLinkPath,
  referrerHost,
  renderSmartLinkPage,
  slugify,
  visitorFrom,
  type SmartLink,
} from './smartlink'

const RELEASE = '6f1d3c1e-1111-4222-8333-444455556666'
const TODAY = new Date('2026-12-04T12:00:00Z')

function link(overrides: Partial<SmartLink> = {}): SmartLink {
  return {
    slug: 'gyal-dem-sugar',
    title: 'Gyal Dem Sugar',
    version: null,
    type: 'single',
    release_date: '2027-01-08',
    released: false,
    artwork_path: `${RELEASE}/a.jpg`,
    artwork_small_path: `${RELEASE}/a-600.jpg`,
    note: null,
    artist: 'Chronic Law',
    label: 'Fyba Glass Music',
    links: [
      { platform: 'spotify', url: 'https://open.spotify.com/track/abc', label: null },
      { platform: 'apple_music', url: 'https://music.apple.com/jm/album/x/1', label: null },
      { platform: 'youtube', url: 'https://youtu.be/xyz', label: null },
      { platform: 'audiomack', url: 'https://audiomack.com/x', label: null },
    ],
    ...overrides,
  }
}

describe('addresses', () => {
  it('reads smart link paths', () => {
    expect(parseLinkPath('/l/Gyal-Dem-Sugar')).toEqual({ kind: 'page', slug: 'gyal-dem-sugar' })
    expect(parseLinkPath('/l/gyal-dem-sugar/go/spotify')).toEqual({ kind: 'go', slug: 'gyal-dem-sugar', platform: 'spotify' })
    expect(parseLinkPath('/l/gyal-dem-sugar/join')).toEqual({ kind: 'join', slug: 'gyal-dem-sugar' })
    expect(parseLinkPath('/l/ab')).toBeNull()
    expect(parseLinkPath('/today')).toBeNull()
    expect(parseLinkPath('/l/gyal/go/../../etc')).toBeNull()
  })

  it('makes clean addresses from titles', () => {
    expect(slugify('Chronic Law: Gyal Dem Sugar!')).toBe('chronic-law-gyal-dem-sugar')
    expect(slugify('Café & Rum')).toBe('cafe-and-rum')
  })

  it('knows platforms from pasted links', () => {
    expect(platformFromUrl('https://open.spotify.com/track/abc?si=1')).toBe('spotify')
    expect(platformFromUrl('https://music.apple.com/jm/album/x/1')).toBe('apple_music')
    expect(platformFromUrl('https://music.youtube.com/watch?v=1')).toBe('youtube_music')
    expect(platformFromUrl('https://youtu.be/xyz')).toBe('youtube')
    expect(platformFromUrl('https://www.boomplay.com/songs/1')).toBe('boomplay')
    expect(platformFromUrl('not a link')).toBeNull()
  })

  it('serves artwork only from plain paths', () => {
    expect(artworkUrl('https://x.supabase.co/', `${RELEASE}/a.jpg`)).toBe(
      `https://x.supabase.co/storage/v1/object/public/artwork/${RELEASE}/a.jpg`,
    )
    expect(artworkUrl('https://x.supabase.co', `${RELEASE}/a.jpg");background:url(evil`)).toBeNull()
    expect(artworkUrl('https://x.supabase.co', null)).toBeNull()
  })
})

describe('who counts', () => {
  it('skips link-preview fetchers and crawlers', () => {
    expect(isBot('WhatsApp/2.23.20.0 A')).toBe(true)
    expect(isBot('facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)')).toBe(true)
    expect(isBot('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')).toBe(true)
    expect(isBot(null)).toBe(true)
    expect(isBot('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1')).toBe(false)
    expect(isBot('Mozilla/5.0 (Linux; Android 13; CUBOT P80) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36')).toBe(false)
  })

  it('keeps one anonymous id per visitor', () => {
    const fresh = visitorFrom(null, () => 'a'.repeat(32))
    expect(fresh.visitor).toBe('a'.repeat(32))
    expect(fresh.setCookie).toContain('fv=aaaa')
    expect(fresh.setCookie).toContain('HttpOnly')
    expect(visitorFrom(`x=1; fv=${'b'.repeat(32)}`, () => 'c')).toEqual({ visitor: 'b'.repeat(32), setCookie: null })
  })

  it('notes where visitors came from', () => {
    expect(referrerHost('https://l.instagram.com/?u=x', 'fyba.example')).toBe('instagram.com')
    expect(referrerHost('https://fyba.example/l/x', 'fyba.example')).toBeNull()
    expect(referrerHost('nonsense', 'fyba.example')).toBeNull()
  })
})

describe('the page', () => {
  const page = (overrides: Partial<SmartLink> = {}, state: 'joined' | 'error' | null = null) =>
    renderSmartLinkPage({ link: link(overrides), supabaseUrl: 'https://x.supabase.co', pageUrl: 'https://fyba.example/l/gyal-dem-sugar', state, today: TODAY })

  it('before release: the date, pre-saves and the sign-up', () => {
    const html = page()
    expect(outDate('2027-01-08', TODAY)).toBe('Friday 8 January 2027')
    expect(html).toContain('Out Friday 8 January 2027')
    expect(html).toContain('Pre-save')
    expect(html).toContain('action="/l/gyal-dem-sugar/join"')
    expect(html).toContain('Get an email the day it’s out')
    expect(html).toContain('<meta property="og:description" content="Out Friday 8 January 2027. Get an email when it’s out.">')
  })

  it('after release: every platform, through counted links', () => {
    const html = page({ released: true })
    expect(html).toContain('href="/l/gyal-dem-sugar/go/spotify"')
    expect(html).toContain('<span>YouTube</span><span class="act">Watch</span>')
    expect(html).toContain('content="Listen on Spotify, Apple Music, YouTube and more."')
    expect(html).not.toContain('Pre-save')
  })

  it('previews in WhatsApp and Instagram with the small artwork', () => {
    const html = page()
    expect(html).toContain(`<meta property="og:image" content="https://x.supabase.co/storage/v1/object/public/artwork/${RELEASE}/a-600.jpg">`)
    expect(html).toContain('<title>Gyal Dem Sugar by Chronic Law</title>')
  })

  it('never lets a title or note break the page', () => {
    const html = page({ title: '<script>alert(1)</script>', note: '"quoted" & <b>bold</b>' })
    expect(html).not.toContain('<script>alert')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('&quot;quoted&quot; &amp; &lt;b&gt;')
  })

  it('thanks the fan after signing up, and explains a bad email', () => {
    expect(page({}, 'joined')).toContain('You’re on the list')
    expect(page({}, 'joined')).not.toContain('<form')
    expect(page({}, 'error')).toContain('doesn’t look right')
  })
})

describe('the worker', () => {
  afterEach(() => vi.unstubAllGlobals())

  function setup(answers: Record<string, { status?: number; body?: unknown }>) {
    const calls: { fn: string; args: Record<string, unknown> }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init: RequestInit) => {
        const fn = input.split('/rpc/')[1] ?? ''
        calls.push({ fn, args: JSON.parse(String(init.body)) })
        const answer = answers[fn] ?? { status: 204 }
        return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status ?? 200 })
      }),
    )
    const waits: Promise<unknown>[] = []
    const ctx: Ctx = { waitUntil: (p) => waits.push(p) }
    const env: Env = {
      ASSETS: { fetch: async () => new Response('app shell') },
      SUPABASE_URL: 'https://x.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    }
    return { calls, waits, ctx, env }
  }

  const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'

  function request(path: string, init: RequestInit & { country?: string } = {}) {
    const req = new Request(`https://fyba.example${path}`, {
      ...init,
      headers: { 'user-agent': PHONE, ...(init.headers as Record<string, string>) },
    }) as Request & { cf?: { country?: string; city?: string } }
    req.cf = { country: init.country ?? 'JM', city: 'Kingston' }
    return req
  }

  it('leaves everything but smart links to the app', async () => {
    const { env, ctx } = setup({})
    const response = await worker.fetch(new Request('https://fyba.example/studio'), env, ctx)
    expect(await response.text()).toBe('app shell')
  })

  it('draws the page and counts the view with the country', async () => {
    const { env, ctx, calls, waits } = setup({ smart_link: { body: link() } })
    const response = await worker.fetch(request('/l/gyal-dem-sugar', { headers: { referer: 'https://l.instagram.com/' } }), env, ctx)
    await Promise.all(waits)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/html')
    expect(response.headers.get('set-cookie')).toContain('fv=')
    expect(await response.text()).toContain('Gyal Dem Sugar')
    expect(calls.map((c) => c.fn)).toEqual(['smart_link', 'record_link_event'])
    expect(calls[1]?.args).toMatchObject({ p_kind: 'view', p_country: 'JM', p_city: 'Kingston', p_referrer: 'instagram.com' })
  })

  it('shows previews to WhatsApp without counting it', async () => {
    const { env, ctx, calls } = setup({ smart_link: { body: link() } })
    const response = await worker.fetch(request('/l/gyal-dem-sugar', { headers: { 'user-agent': 'WhatsApp/2.24' } }), env, ctx)
    expect(response.status).toBe(200)
    expect(calls.map((c) => c.fn)).toEqual(['smart_link'])
  })

  it('counts a click, then sends the fan on', async () => {
    const { env, ctx, calls, waits } = setup({ smart_link: { body: link({ released: true }) } })
    const response = await worker.fetch(request('/l/gyal-dem-sugar/go/spotify', { country: 'GB' }), env, ctx)
    await Promise.all(waits)
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('https://open.spotify.com/track/abc')
    expect(calls[1]?.args).toMatchObject({ p_kind: 'click', p_platform: 'spotify', p_country: 'GB' })
  })

  it('sends a click on a missing platform back to the page', async () => {
    const { env, ctx } = setup({ smart_link: { body: link() } })
    const response = await worker.fetch(request('/l/gyal-dem-sugar/go/tidal'), env, ctx)
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/l/gyal-dem-sugar')
  })

  it('signs a fan up and comes back to the page', async () => {
    const { env, ctx, calls } = setup({})
    const form = new URLSearchParams({ email: 'fan@example.com' })
    const response = await worker.fetch(
      request('/l/gyal-dem-sugar/join', { method: 'POST', body: form, headers: { 'content-type': 'application/x-www-form-urlencoded' } }),
      env,
      ctx,
    )
    expect(response.status).toBe(303)
    expect(response.headers.get('location')).toBe('/l/gyal-dem-sugar?joined=1')
    expect(calls[0]).toMatchObject({ fn: 'join_list', args: { p_email: 'fan@example.com', p_country: 'JM' } })
  })

  it('explains a refused sign-up', async () => {
    const { env, ctx } = setup({ join_list: { status: 400, body: { message: 'That email address doesn’t look right.' } } })
    const form = new URLSearchParams({ email: 'nope' })
    const response = await worker.fetch(
      request('/l/gyal-dem-sugar/join', { method: 'POST', body: form, headers: { 'content-type': 'application/x-www-form-urlencoded' } }),
      env,
      ctx,
    )
    expect(response.headers.get('location')).toBe('/l/gyal-dem-sugar?error=email')
  })

  it('says so when a link isn’t live, and when the database is down', async () => {
    const off = setup({ smart_link: { body: null } })
    expect((await worker.fetch(request('/l/gyal-dem-sugar'), off.env, off.ctx)).status).toBe(404)
    const down = setup({ smart_link: { status: 500, body: { message: 'x' } } })
    const response = await handleLink(request('/l/gyal-dem-sugar'), down.env, down.ctx, new URL('https://fyba.example/l/gyal-dem-sugar'), {
      kind: 'page',
      slug: 'gyal-dem-sugar',
    })
    expect(response.status).toBe(503)
  })
})

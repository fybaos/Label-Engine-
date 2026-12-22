import { describe, expect, it } from 'vitest'
import { sealToken } from './connect'
import {
  engineKey,
  engineKeyHash,
  mediaKind,
  publishTo,
  runEngine,
  textWithLink,
  titleFrom,
  type ClaimedAccount,
  type ClaimedPost,
} from '../../worker/engine'

type Call = { url: string; init?: RequestInit }

function fakeFetch(answer: (call: Call) => Response) {
  const calls: Call[] = []
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), init }
    calls.push(call)
    return answer(call)
  }) as typeof fetch
  return { f, calls }
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

const post = (over: Partial<ClaimedPost> = {}): ClaimedPost => ({
  id: 'p1', org_id: 'o1', caption: 'Out now #reggae', media_url: null, results: {}, attempts: 1, accounts: [], ...over,
})
const account = (platform: ClaimedAccount['platform'], over: Partial<ClaimedAccount> = {}): ClaimedAccount => ({
  id: `a-${platform}`, platform, external_id: '42', token_enc: null, refresh_enc: null, expires_at: null, ...over,
})

describe('the engine key', () => {
  it('is the same for the same secret, and only its hash goes to the database', async () => {
    const key = await engineKey('secret-one')
    expect(key).toMatch(/^[0-9a-f]{64}$/)
    expect(await engineKey('secret-one')).toBe(key)
    expect(await engineKey('secret-two')).not.toBe(key)
    const hash = await engineKeyHash('secret-one')
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(hash).not.toBe(key)
  })
})

describe('post helpers', () => {
  it('tells pictures from videos', () => {
    expect(mediaKind('https://x.io/a.JPG?x=1')).toBe('image')
    expect(mediaKind('https://x.io/clip.mp4')).toBe('video')
    expect(mediaKind('https://x.io/page')).toBeNull()
    expect(mediaKind(null)).toBeNull()
  })
  it('adds the media link for text-only places and keeps to the limit', () => {
    expect(textWithLink('Hi', 'https://x.io/a.mp4', 280)).toBe('Hi\nhttps://x.io/a.mp4')
    expect([...textWithLink('a'.repeat(300), null, 280)].length).toBe(280)
  })
  it('makes a video title from the first line, without hashtags', () => {
    expect(titleFrom('Island Fever out now #reggae\nmore')).toBe('Island Fever out now')
    expect(titleFrom('#only')).toBe('New video')
  })
})

describe('publishing to each platform', () => {
  it('posts text to a Facebook Page feed', async () => {
    const { f, calls } = fakeFetch(() => json({ id: '42_9' }))
    const r = await publishTo(account('facebook'), 'tok', post(), {}, f)
    expect(r).toMatchObject({ ok: true, id: '42_9' })
    expect(calls[0]?.url).toContain('/42/feed')
    expect(String(calls[0]?.init?.body)).toContain('message=Out+now')
  })
  it('posts a picture to Instagram in two steps', async () => {
    const { f, calls } = fakeFetch((c) => (c.url.endsWith('/media') ? json({ id: 'c1' }) : json({ id: 'm1' })))
    const r = await publishTo(account('instagram'), 'tok', post({ media_url: 'https://x.io/a.jpg' }), {}, f)
    expect(r).toMatchObject({ ok: true, id: 'm1' })
    expect(calls.map((c) => c.url.split('/').pop())).toEqual(['media', 'media_publish'])
  })
  it('waits for Instagram to finish a video, and remembers the container', async () => {
    const { f } = fakeFetch((c) => (c.url.endsWith('/media') ? json({ id: 'c1' }) : json({ status_code: 'IN_PROGRESS' })))
    const r = await publishTo(account('instagram'), 'tok', post({ media_url: 'https://x.io/a.mp4' }), {}, f)
    expect(r).toMatchObject({ ok: false, retry: true, container: 'c1' })
  })
  it('says Instagram needs media', async () => {
    const { f } = fakeFetch(() => json({}))
    expect(await publishTo(account('instagram'), 'tok', post(), {}, f)).toMatchObject({ ok: false, retry: false })
  })
  it('posts to X and retries when X is busy', async () => {
    const ok = fakeFetch(() => json({ data: { id: 't1' } }, 201))
    expect(await publishTo(account('x'), 'tok', post(), {}, ok.f)).toMatchObject({ ok: true, id: 't1' })
    const busy = fakeFetch(() => json({ title: 'Too Many Requests' }, 429))
    expect(await publishTo(account('x'), 'tok', post(), {}, busy.f)).toMatchObject({ ok: false, retry: true })
  })
  it('posts to a Discord channel through its webhook only', async () => {
    const { f, calls } = fakeFetch(() => json({ id: 'd1' }))
    expect(await publishTo(account('discord'), 'https://discord.com/api/webhooks/1/abc', post(), {}, f)).toMatchObject({ ok: true })
    expect(calls[0]?.url).toBe('https://discord.com/api/webhooks/1/abc?wait=true')
    expect(await publishTo(account('discord'), 'https://evil.example/x', post(), {}, f)).toMatchObject({ ok: false, retry: false })
  })
  it('never tries WhatsApp Channels', async () => {
    const { f, calls } = fakeFetch(() => json({}))
    expect(await publishTo(account('whatsapp_channel'), 'tok', post(), {}, f)).toMatchObject({ ok: false, retry: false })
    expect(calls).toHaveLength(0)
  })
})

describe('a run', () => {
  const env = { SUPABASE_URL: 'https://db.example', SUPABASE_PUBLISHABLE_KEY: 'pk', TOKEN_KEY: 'secret-one' }

  it('only ticks when no account can be connected yet', async () => {
    const { f, calls } = fakeFetch(() => json({ daily: 1, weekly: 0 }))
    const run = await runEngine({ ...env, TOKEN_KEY: undefined }, f)
    expect(run.tick).toEqual({ daily: 1, weekly: 0 })
    expect(calls.map((c) => c.url.split('/').pop())).toEqual(['engine_tick'])
  })

  it('claims due posts, publishes them and reports back', async () => {
    const token = await sealToken('secret-one', 'https://discord.com/api/webhooks/1/abc')
    const claimed = [post({ accounts: [account('discord', { token_enc: token }), account('x', { id: 'done-x' })], results: { 'done-x': { ok: true, id: 't0' } } })]
    let reported: Record<string, unknown> | null = null
    const { f, calls } = fakeFetch((c) => {
      if (c.url.endsWith('/engine_tick')) return json({ daily: 0 })
      if (c.url.endsWith('/engine_claim_posts')) return json(claimed)
      if (c.url.endsWith('/engine_post_result')) {
        reported = JSON.parse(String(c.init?.body)) as Record<string, unknown>
        return json('posted')
      }
      return json({ id: 'd1' })
    })
    const run = await runEngine(env, f)
    expect(run.posts).toEqual([{ id: 'p1', status: 'posted' }])
    expect(calls.some((c) => c.url.includes('api.x.com'))).toBe(false)
    expect(reported).toMatchObject({ p_ok: true, p_retry: false, p_key: await engineKey('secret-one') })
  })
})

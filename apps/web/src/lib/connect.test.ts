import { describe, expect, it } from 'vitest'
import { authorizeUrl, backToApp, connectSetup, openToken, pkceFor, readTokenResponse, redirectUri, sealToken } from './connect'

const env = { TOKEN_KEY: 'k'.repeat(40), META_APP_ID: '123', META_APP_SECRET: 's', X_CLIENT_ID: 'xid', X_CLIENT_SECRET: 'xs' }

describe('connect setup', () => {
  it('marks a platform ready only with its keys and the token key', () => {
    const s = connectSetup(env)
    expect(s.platforms.instagram).toBe(true)
    expect(s.platforms.facebook).toBe(true)
    expect(s.platforms.x).toBe(true)
    expect(s.platforms.youtube).toBe(false)
    expect(s.platforms.whatsapp_channel).toBe(false)
    expect(connectSetup({ ...env, TOKEN_KEY: '' }).platforms.instagram).toBe(false)
    expect(s.email).toBe(false)
    expect(connectSetup({ RESEND_API_KEY: 're', BLAST_FROM: 'Fyba <hi@fyba.com>' }).email).toBe(true)
  })
})

describe('sign-in addresses', () => {
  it('builds each platform’s own sign-in page with the state', () => {
    const ig = new URL(authorizeUrl(env, 'instagram', 'https://app.test', 'st8', null))
    expect(ig.origin).toBe('https://www.facebook.com')
    expect(ig.searchParams.get('state')).toBe('st8')
    expect(ig.searchParams.get('redirect_uri')).toBe('https://app.test/connect/callback/instagram')
    expect(ig.searchParams.get('scope')).toContain('instagram_content_publish')
    const x = new URL(authorizeUrl(env, 'x', 'https://app.test/', 'st8', 'chal'))
    expect(x.searchParams.get('code_challenge')).toBe('chal')
    expect(x.searchParams.get('code_challenge_method')).toBe('S256')
    expect(() => authorizeUrl(env, 'whatsapp_channel', 'https://app.test', 's', null)).toThrow()
    expect(redirectUri('https://app.test/', 'youtube')).toBe('https://app.test/connect/callback/youtube')
  })
})

describe('tokens', () => {
  it('reads token answers from each platform', () => {
    const now = new Date('2026-12-20T00:00:00Z')
    const t = readTokenResponse({ access_token: 'a', refresh_token: 'r', expires_in: 3600, scope: 'x y' }, now)
    expect(t).toEqual({ access: 'a', refresh: 'r', expiresAt: '2026-12-20T01:00:00.000Z', scopes: 'x y' })
    expect(readTokenResponse({ data: { access_token: 'tt' } }, now).access).toBe('tt')
    expect(readTokenResponse({ access_token: 'd', webhook: { url: 'https://discord.com/api/webhooks/1/abc' } }, now).access).toContain('webhooks')
    expect(() => readTokenResponse({ error: 'invalid_grant' }, now)).toThrow('invalid_grant')
  })

  it('seals and opens tokens, and a wrong key can’t open them', async () => {
    const sealed = await sealToken('secret', 'access-123')
    expect(sealed.startsWith('v1.')).toBe(true)
    expect(sealed).not.toContain('access-123')
    expect(await openToken('secret', sealed)).toBe('access-123')
    await expect(openToken('other', sealed)).rejects.toThrow()
  })

  it('derives the same PKCE pair from the same state', async () => {
    const a = await pkceFor('secret', 'state1')
    const b = await pkceFor('secret', 'state1')
    const c = await pkceFor('secret', 'state2')
    expect(a).toEqual(b)
    expect(a.verifier).not.toBe(c.verifier)
    expect(a.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })

  it('sends people back to the app with a note', () => {
    expect(backToApp('https://app.test', { platform: 'x', ok: true })).toBe('https://app.test/?connected=x#/posts')
    expect(backToApp('https://app.test', { platform: 'x', ok: false, message: 'Nope' })).toContain('connect_error=x')
  })
})

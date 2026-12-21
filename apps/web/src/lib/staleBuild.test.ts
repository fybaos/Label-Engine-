import { afterEach, describe, expect, it, vi } from 'vitest'
import { isStaleBuildError, reloadForNewVersion } from './staleBuild'
import { missingAssetAs404 } from '../../worker/index'

describe('stale build', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('recognises the errors browsers give for an old build’s missing file', () => {
    expect(isStaleBuildError(new TypeError("'text/html' is not a valid JavaScript MIME type."))).toBe(true)
    expect(isStaleBuildError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/Posts-abc.js'))).toBe(true)
    expect(isStaleBuildError(new TypeError('Importing a module script failed.'))).toBe(true)
    expect(isStaleBuildError(new Error('l is not a function'))).toBe(false)
  })

  it('reloads once, then not again within a minute', () => {
    const reload = vi.fn()
    vi.stubGlobal('window', { location: { reload } })
    const store = new Map<string, string>()
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }
    expect(reloadForNewVersion(1_000_000, storage)).toBe(true)
    expect(reloadForNewVersion(1_030_000, storage)).toBe(false)
    expect(reloadForNewVersion(1_070_000, storage)).toBe(true)
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('turns the app page served for a missing build file into a 404', () => {
    const html = new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })
    expect(missingAssetAs404(html).status).toBe(404)
    const js = new Response('export {}', { headers: { 'content-type': 'text/javascript' } })
    expect(missingAssetAs404(js).status).toBe(200)
  })
})

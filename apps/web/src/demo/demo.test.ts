import { createClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { demoFetch, demoSessionStorage, matches, shiftDates } from './demo'

const client = createClient('https://demo.fyba.invalid', 'demo', {
  global: { fetch: demoFetch },
  auth: { storageKey: 'k', storage: demoSessionStorage('k'), persistSession: true, autoRefreshToken: false, detectSessionInUrl: false },
})

describe('the demo', () => {
  it('signs in as the demo person without a server', async () => {
    const { data } = await client.auth.getSession()
    expect(data.session?.user.email).toBe('you@fyba.demo')
  })

  it('answers the app’s queries from the sample data', async () => {
    const orgs = await client.from('organizations').select('id, name').order('name')
    expect(orgs.error).toBeNull()
    expect((orgs.data as { name: string }[])[0]!.name).toBe('Fyba Music')
    const orgId = (orgs.data as { id: string }[])[0]!.id
    const artists = await client.from('artists').select('id, name').eq('org_id', orgId).order('name')
    expect((artists.data as { name: string }[]).map((a) => a.name)).toEqual(['Fyba', 'Jah Tavi', 'Kemora'])
    const settings = await client.from('studio_settings').select('business_name').eq('org_id', orgId).maybeSingle()
    expect((settings.data as { business_name: string }).business_name).toBe('Fyba Studio')
    const none = await client.from('org_controls').select('crisis_on').eq('org_id', orgId).maybeSingle()
    expect(none.error).toBeNull()
    expect(none.data).toBeNull()
    const money = await client.from('show_money').select('*')
    expect((money.data as unknown[]).length).toBe(3)
  })

  it('keeps changes in the page', async () => {
    const orgs = await client.from('organizations').select('id')
    const orgId = (orgs.data as { id: string }[])[0]!.id
    const added = await client.from('tasks').insert({ org_id: orgId, title: 'Demo task' }).select('id, title').single()
    expect((added.data as { title: string }).title).toBe('Demo task')
    await client.from('tasks').delete().eq('id', (added.data as { id: string }).id)
    const left = await client.from('tasks').select('id').eq('title', 'Demo task')
    expect(left.data).toEqual([])
    const reach = await client.rpc('blast_audience', { p_artist: 'nobody', p_countries: [] })
    expect(reach.data).toBe(0)
  })

  it('filters like the real API', () => {
    expect(matches({ a: 5 }, 'a', 'gte.3')).toBe(true)
    expect(matches({ a: 'x' }, 'a', 'in.(x,y)')).toBe(true)
    expect(matches({ a: null }, 'a', 'is.null')).toBe(true)
    expect(matches({ a: 'x' }, 'a', 'not.is.null')).toBe(true)
  })

  it('moves sample dates up to today', () => {
    expect(shiftDates({ d: '2026-01-01', t: '2026-01-01T10:00:00+00:00', n: 'x' }, 2)).toEqual({ d: '2026-01-03', t: '2026-01-03T10:00:00.000Z', n: 'x' })
  })
})

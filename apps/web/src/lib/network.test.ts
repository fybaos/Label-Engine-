import { describe, expect, it } from 'vitest'
import { fileSlug, packLink, packMessage, searchContacts, type Contact } from './network'

const c = (partial: Partial<Contact>): Contact => ({
  id: 'x', org_id: 'o', name: 'DJ Bounty', kind: 'dj', outlet: 'Irie FM', city: 'Kingston', country: 'JM', email: null, phone: null,
  instagram: 'djbounty', notes: null, source: 'manual', event_id: null, consented_at: null, created_at: '2026-12-19T00:00:00Z', ...partial,
})

describe('network helpers', () => {
  it('makes safe file names', () => {
    expect(fileSlug('Hawt Of It (Clean)')).toBe('hawt-of-it-clean')
    expect(fileSlug('Énergie!!')).toBe('energie')
    expect(fileSlug('***')).toBe('track')
  })

  it('searches contacts', () => {
    const list = [c({ id: '1' }), c({ id: '2', name: 'Kim Press', kind: 'press', outlet: 'The Gleaner', instagram: null })]
    expect(searchContacts(list, 'irie', 'all').map((x) => x.id)).toEqual(['1'])
    expect(searchContacts(list, '', 'press').map((x) => x.id)).toEqual(['2'])
  })

  it('writes the link and the message', () => {
    expect(packLink('https://fyba.app', 'abc')).toBe('https://fyba.app/#/p/abc')
    expect(packMessage('DJ Bounty', 'Hawt Of It DJ pack', 'Fyba Records', 'L')).toBe("Hi DJ, here's Hawt Of It DJ pack from Fyba Records, just for you: L")
  })
})

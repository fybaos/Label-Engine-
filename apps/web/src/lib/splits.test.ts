import { describe, expect, it } from 'vitest'
import { formatShare, sheetMatches, sheetProgress, shortFingerprint, signingLink, signingMessage } from './splits'

const writer = (party_id: string, role: string, share: number) => ({
  party_id,
  role,
  share,
  name: party_id,
  legal_name: null,
  pro: null,
  ipi: null,
  publisher: null,
})

describe('split sheets', () => {
  it('knows when the song’s splits still match the sheet', () => {
    const snapshot = { writers: [writer('a', 'composer_lyricist', 60), writer('b', 'composer', 40)] }
    expect(sheetMatches(snapshot, [{ party_id: 'b', role: 'composer', share: 40 }, { party_id: 'a', role: 'composer_lyricist', share: 60 }])).toBe(true)
    expect(sheetMatches(snapshot, [{ party_id: 'a', role: 'composer_lyricist', share: 50 }, { party_id: 'b', role: 'composer', share: 50 }])).toBe(false)
    expect(sheetMatches(snapshot, [{ party_id: 'a', role: 'composer_lyricist', share: 60 }])).toBe(false)
  })

  it('counts signatures', () => {
    const s = (signed: boolean, declined = false) => ({ signed_at: signed ? 'x' : null, declined_at: declined ? 'x' : null })
    expect(sheetProgress('out', [s(true), s(false), s(false, true)])).toBe('1 of 3 signed, 1 declined')
    expect(sheetProgress('out', [s(true), s(true)])).toBe('Signed by everyone')
    expect(sheetProgress('signed', [])).toBe('Signed by everyone')
    expect(sheetProgress('void', [s(true)])).toBe('Void')
  })

  it('builds the link and the message', () => {
    const link = signingLink('abc', 'https://app.example', '/')
    expect(link).toBe('https://app.example/#/s/abc')
    const message = signingMessage({ writer: 'Jane Brown', song: 'Island Love', share: 33.333, link, from: 'Fyba' })
    expect(message).toContain('Hi Jane,')
    expect(message).toContain('you at 33.33%')
    expect(message).toContain(link)
  })

  it('formats shares and fingerprints', () => {
    expect(formatShare(50)).toBe('50%')
    expect(formatShare(12.5)).toBe('12.5%')
    expect(shortFingerprint('0123456789abcdef0123')).toBe('0123 4567 89AB CDEF')
  })
})

import { describe, expect, it } from 'vitest'
import { beatAvailability, beatMeta, DEFAULT_TERMS, licenceClauses, licenceLabel, licenceStatusText, parseLimit, type LicenceView } from './beats'

function view(overrides: Partial<LicenceView> = {}): LicenceView {
  return {
    id: 'l1',
    number: 7,
    status: 'issued',
    licensor: 'Fyba Glass Music',
    beat_title: 'Sunset Riddim',
    beat_bpm: 92,
    beat_key: 'F#m',
    kind: 'lease',
    licensee_name: 'Jane Brown',
    artist_name: 'J Wave',
    song_title: 'Island Love',
    currency: 'USD',
    price_cents: 5000,
    credit_line: null,
    extra_terms: null,
    governing_law: 'Jamaica',
    issued_at: '2026-12-17T15:00:00Z',
    signed_at: null,
    signed_name: null,
    voided_at: null,
    ...DEFAULT_TERMS.lease,
    ...overrides,
  }
}

const text = (v: LicenceView) => licenceClauses(v).map((c) => `${c.heading}: ${c.text}`).join('\n')

describe('licence wording', () => {
  it('names the parties, the beat, the song and the price', () => {
    const out = text(view())
    expect(out).toContain('Fyba Glass Music (“the producer”) and Jane Brown, recording as J Wave (“you”)')
    expect(out).toContain('“Sunset Riddim” (92 BPM, F#m)')
    expect(out).toContain('a new song called “Island Love”')
    expect(out).toContain('$50, paid in full')
    expect(out).toContain('laws of Jamaica')
  })

  it('spells out a lease’s limits', () => {
    const out = text(view())
    expect(out).toContain('up to 100,000 streams across all platforms')
    expect(out).toContain('up to 2,000 downloads and physical copies sold')
    expect(out).toContain('up to 1 music video;')
    expect(out).toContain('non-exclusive')
    expect(out).toContain('5 years from the date it’s issued. When a limit is reached')
    expect(out).toContain('keeps the copyright in the beat')
    expect(out).not.toContain('Master royalties')
  })

  it('makes an exclusive unlimited and takes the beat off sale', () => {
    const out = text(view({ kind: 'exclusive', ...DEFAULT_TERMS.exclusive, master_percent: 2.5 }))
    expect(out).toContain('unlimited streams')
    expect(out).toContain('take it off sale')
    expect(out).toContain('issued before that date stay valid')
    expect(out).toContain('For as long as copyright in the song lasts.')
    expect(out).toContain('2.5% of what the new recording earns')
  })

  it('handles no videos, no radio, custom credit and extra terms', () => {
    const out = text(view({ video_limit: 0, radio: false, credit_line: 'Prod. by Fyba', extra_terms: 'Stems included.' }))
    expect(out).toContain('no music videos')
    expect(out).toContain('no radio or TV play')
    expect(out).toContain('“Prod. by Fyba”')
    expect(out).toContain('Also agreed: Stems included.')
  })

  it('falls back to the producer’s name for credit and place for law', () => {
    const out = text(view({ governing_law: null, artist_name: null, song_title: null }))
    expect(out).toContain('“Prod. by Fyba Glass Music”')
    expect(out).toContain('where the producer is based')
    expect(out).toContain('use it in one new song')
    expect(out).toContain('and Jane Brown (“you”)')
  })
})

describe('labels and status', () => {
  it('numbers licences', () => {
    expect(licenceLabel(7)).toBe('L-0007')
    expect(licenceLabel(null)).toBe('Draft licence')
  })
  it('describes the beat', () => {
    expect(beatMeta({ bpm: 92, musical_key: 'F#m', genre: 'Dancehall' })).toBe('Dancehall, 92 BPM, F#m')
    expect(beatMeta({ bpm: null, musical_key: null })).toBe('')
  })
  it('knows when a beat is off sale', () => {
    expect(beatAvailability({ sold_exclusive_at: null, archived: false }).open).toBe(true)
    expect(beatAvailability({ sold_exclusive_at: '2026-12-17T00:00:00Z', archived: false }).text).toBe('Sold exclusively')
    expect(beatAvailability({ sold_exclusive_at: null, archived: true }).open).toBe(false)
  })
  it('says who issued and signed it, and when', () => {
    expect(licenceStatusText(view({ signed_at: '2026-12-18T10:00:00Z', signed_name: 'Jane Brown' }))).toBe(
      'Issued 17 December 2026 by Fyba Glass Music. Signed by Jane Brown on 18 December 2026.',
    )
    expect(licenceStatusText(view({ issued_at: null }))).toContain('Draft')
  })
  it('reads limits', () => {
    expect(parseLimit('')).toBeNull()
    expect(parseLimit('Unlimited')).toBeNull()
    expect(parseLimit('100,000')).toBe(100000)
    expect(parseLimit('1.5')).toBe('bad')
  })
})

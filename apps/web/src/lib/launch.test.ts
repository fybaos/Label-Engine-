import { describe, expect, it } from 'vitest'
import { draftDescription, linkStats, linksFromOdesli, pitchSheet, pitchWindow, stepDate, stepsFor, type LinkEvent } from './launch'

describe('the launch plan', () => {
  it('times every step from release day', () => {
    const steps = stepsFor('single')
    expect(steps).toHaveLength(11)
    expect(steps.map((s) => [s.key, stepDate('2027-01-08', s.offset)])).toContainEqual(['deliver', '2026-12-11'])
    expect(steps.map((s) => [s.key, stepDate('2027-01-08', s.offset)])).toContainEqual(['pitch_deadline', '2027-01-01'])
    expect(steps.map((s) => [s.key, stepDate('2027-01-08', s.offset)])).toContainEqual(['week_one', '2027-01-15'])
  })

  it('leaves the Spotify pitch out for riddims and compilations, like the database does', () => {
    expect(stepsFor('riddim').map((s) => s.key)).not.toContain('pitch')
    expect(stepsFor('compilation')).toHaveLength(9)
  })
})

describe('the pitch window', () => {
  it('counts down to the 7-day line, then closes', () => {
    expect(pitchWindow(null, '2026-12-04')).toEqual({ state: 'no-date' })
    expect(pitchWindow('2027-01-08', '2026-12-04')).toEqual({ state: 'open', deadline: '2027-01-01', daysLeft: 28 })
    expect(pitchWindow('2027-01-08', '2027-01-01')).toEqual({ state: 'open', deadline: '2027-01-01', daysLeft: 0 })
    expect(pitchWindow('2027-01-08', '2027-01-02')).toEqual({ state: 'closed', deadline: '2027-01-01' })
  })

  it('drafts a description to rewrite, within 500 characters', () => {
    const text = draftDescription({
      title: 'Gyal Dem Sugar',
      artist: 'Chronic Law',
      type: 'single',
      genres: ['Dancehall'],
      moods: ['Energetic'],
      hometown: 'Portmore, Jamaica',
      story: 'Built on a summer riddim. '.repeat(40),
    })
    expect(text.startsWith('“Gyal Dem Sugar” is an energetic Dancehall single by Chronic Law from Portmore, Jamaica.')).toBe(true)
    expect(text.length).toBeLessThanOrEqual(500)
  })

  it('lays out what Spotify for Artists asks', () => {
    const sheet = pitchSheet({
      song: 'Gyal Dem Sugar',
      artist: 'Chronic Law',
      releaseDate: '2027-01-08',
      genres: ['Dancehall', 'Reggae'],
      moods: ['Party'],
      styles: [],
      instruments: ['Bass'],
      language: 'English',
      hometown: null,
      description: 'A summer single.',
    })
    expect(sheet).toBe(
      [
        'Song: Gyal Dem Sugar by Chronic Law',
        'Release date: 2027-01-08',
        'Genres: Dancehall, Reggae',
        'Moods: Party',
        'Instruments: Bass',
        'Language: English',
        '',
        'A summer single.',
      ].join('\n'),
    )
  })
})

describe('finding links', () => {
  it('maps Odesli’s answer to our platforms, in smart-link order', () => {
    const links = linksFromOdesli({
      linksByPlatform: {
        deezer: { url: 'https://www.deezer.com/track/1' },
        appleMusic: { url: 'https://music.apple.com/jm/album/x/1?i=2' },
        spotify: { url: 'https://open.spotify.com/track/abc' },
        napster: { url: 'https://napster.com/x' },
        youtube: { url: 'javascript:alert(1)' },
      },
    })
    expect(links).toEqual([
      { platform: 'spotify', url: 'https://open.spotify.com/track/abc' },
      { platform: 'apple_music', url: 'https://music.apple.com/jm/album/x/1?i=2' },
      { platform: 'deezer', url: 'https://www.deezer.com/track/1' },
    ])
    expect(linksFromOdesli(null)).toEqual([])
  })
})

describe('numbers', () => {
  const event = (kind: LinkEvent['kind'], extra: Partial<LinkEvent> = {}): LinkEvent => ({
    kind,
    platform: null,
    country: 'JM',
    visitor: 'v1',
    created_at: '2026-12-04T10:00:00Z',
    ...extra,
  })

  it('adds up views, people, clicks, countries and days', () => {
    const stats = linkStats(
      [
        event('view'),
        event('view', { visitor: 'v2', country: 'GB', created_at: '2026-12-01T10:00:00Z' }),
        event('view', { visitor: 'v2', country: 'GB' }),
        event('click', { platform: 'spotify' }),
        event('click', { platform: 'spotify', country: 'GB', visitor: 'v2' }),
        event('click', { platform: 'audiomack', country: null }),
        event('signup'),
      ],
      '2026-12-04',
    )
    expect(stats).toMatchObject({ views: 3, visitors: 2, clicks: 3, signups: 1, clickRate: 1 })
    expect(stats.platforms).toEqual([
      { platform: 'spotify', clicks: 2 },
      { platform: 'audiomack', clicks: 1 },
    ])
    expect(stats.countries).toEqual([
      { country: 'GB', views: 2, clicks: 1 },
      { country: 'JM', views: 1, clicks: 1 },
    ])
    expect(stats.daily).toHaveLength(14)
    expect(stats.daily.at(-1)).toBe(2)
    expect(stats.daily.at(-4)).toBe(1)
  })
})

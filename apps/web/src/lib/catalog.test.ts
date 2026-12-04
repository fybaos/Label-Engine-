import { describe, expect, it } from 'vitest'
import {
  cleanCode,
  formatDuration,
  formatIsrc,
  formatIswc,
  isIsrc,
  isIswc,
  isUpc,
  issueSummary,
  parseDuration,
  recordingIssues,
  releaseIssues,
  splitTotal,
  type CatalogData,
  type Recording,
  type Release,
} from './catalog'

describe('codes', () => {
  it('cleans codes the same way the database does', () => {
    expect(cleanCode(' us-abc-26-00001 ')).toBe('USABC2600001')
    expect(cleanCode('T-123.456.789-0')).toBe('T1234567890')
    expect(cleanCode('1 99502 35901 0')).toBe('199502359010')
  })
  it('recognises real formats', () => {
    expect(isIsrc('USABC2600001')).toBe(true)
    expect(isIsrc('USABC260001')).toBe(false)
    expect(isUpc('199502359010')).toBe(true)
    expect(isUpc('1995023590')).toBe(false)
    expect(isIswc('T1234567890')).toBe(true)
  })
  it('formats codes for reading', () => {
    expect(formatIsrc('USABC2600001')).toBe('US-ABC-26-00001')
    expect(formatIswc('T1234567890')).toBe('T-123.456.789-0')
  })
})

describe('durations', () => {
  it('reads m:ss and plain seconds', () => {
    expect(parseDuration('3:05')).toBe(185)
    expect(parseDuration('185')).toBe(185)
    expect(parseDuration('1:02:03')).toBe(3723)
    expect(parseDuration('3:75')).toBeNull()
    expect(parseDuration('abc')).toBeNull()
    expect(formatDuration(185)).toBe('3:05')
  })
})

const release: Release = {
  id: 'rel', org_id: 'org', artist_id: 'artist', title: 'Hawt Of It', version: null, release_type: 'single',
  status: 'planning', release_date: '2027-02-03', upc: null, catalog_number: null, distributor: 'Symphonic',
  label_name: null, notes: null, created_at: '2026-12-03T00:00:00Z',
  artwork_path: null, artwork_small_path: null, link_slug: null, link_live: false, link_note: null,
}
const recording: Recording = {
  id: 'rec', org_id: 'org', artist_id: 'artist', work_id: 'work', title: 'Hawt Of It', version: null,
  isrc: 'USABC2600001', duration_seconds: 185, explicit: true,
}

function data(overrides: Partial<CatalogData> = {}): CatalogData {
  return {
    releases: [release],
    works: [{ id: 'work', org_id: 'org', artist_id: 'artist', title: 'Hawt Of It', iswc: null }],
    recordings: [recording],
    tracks: [{ id: 't1', org_id: 'org', release_id: 'rel', recording_id: 'rec', disc_number: 1, track_number: 1 }],
    writers: [
      { id: 'w1', work_id: 'work', party_id: 'p1', role: 'composer_lyricist', share: 60 },
      { id: 'w2', work_id: 'work', party_id: 'p2', role: 'composer', share: 40 },
    ],
    credits: [{ id: 'c1', recording_id: 'rec', party_id: 'p3', role: 'producer', detail: null }],
    registrations: [],
    parties: [
      { id: 'p1', org_id: 'org', name: 'Yaksta', kind: 'person', email: null, country: 'JM', pro: 'JACAP', ipi: '00123456789', publisher_name: null },
      { id: 'p2', org_id: 'org', name: 'Fyba', kind: 'person', email: null, country: 'JM', pro: null, ipi: null, publisher_name: null },
      { id: 'p3', org_id: 'org', name: 'Fyba', kind: 'person', email: null, country: 'JM', pro: null, ipi: null, publisher_name: null },
    ],
    ...overrides,
  }
}

const texts = (issues: { text: string }[]) => issues.map((i) => i.text)

describe('what a recording is missing', () => {
  it('lists writer, registration and clean-version gaps', () => {
    expect(texts(recordingIssues(recording, data()))).toEqual([
      'Fyba needs a PRO (BMI, JACAP, PRS…)',
      'Fyba needs an IPI number',
      'Register the song with a PRO or Songtrust',
      'Register the song with The MLC (US streaming mechanicals)',
      'Register the recording with SoundExchange',
      'Get a letter of direction so SoundExchange pays the producer',
      'Make a clean version for radio',
    ])
  })

  it('flags splits that don’t total 100%', () => {
    const d = data({ writers: [{ id: 'w1', work_id: 'work', party_id: 'p1', role: 'composer_lyricist', share: 50 }] })
    expect(texts(recordingIssues(recording, d))).toContain('Splits add up to 50%, not 100%')
  })

  it('treats Songtrust as covering the PRO and The MLC', () => {
    const d = data({
      registrations: [
        { id: 'r1', work_id: 'work', recording_id: null, society: 'Songtrust', status: 'accepted', reference: null, submitted_on: null, lod_on_file: false },
      ],
    })
    const t = texts(recordingIssues(recording, d))
    expect(t).not.toContain('Register the song with a PRO or Songtrust')
    expect(t).not.toContain('Register the song with The MLC (US streaming mechanicals)')
  })

  it('counts only filed or confirmed registrations', () => {
    const d = data({
      registrations: [
        { id: 'r1', work_id: null, recording_id: 'rec', society: 'SoundExchange', status: 'prepared', reference: null, submitted_on: null, lod_on_file: true },
      ],
    })
    const t = texts(recordingIssues(recording, d))
    expect(t).toContain('Register the recording with SoundExchange')
    expect(t).not.toContain('Get a letter of direction so SoundExchange pays the producer')
  })

  it('needs the ISRC before release, and a producer credit', () => {
    const d = data({ credits: [] })
    const issues = recordingIssues({ ...recording, isrc: null }, d)
    expect(issues[0]).toMatchObject({ level: 'blocker', text: 'Add the ISRC' })
    expect(texts(issues)).toContain('Credit the producer')
  })

  it('stops asking for a clean version once one exists', () => {
    const clean = { ...recording, id: 'rec-clean', version: 'Clean', explicit: false }
    expect(texts(recordingIssues(recording, data({ recordings: [recording, clean] })))).not.toContain('Make a clean version for radio')
  })
})

describe('what a release is missing', () => {
  it('asks for the UPC gently while planning, firmly once sent', () => {
    expect(releaseIssues(release, data())[0]).toMatchObject({ level: 'todo', text: 'Add the UPC once your distributor gives you one' })
    expect(releaseIssues({ ...release, status: 'submitted' }, data())[0]).toMatchObject({ level: 'blocker', text: 'Add the UPC' })
  })
  it('prefixes track gaps with the track number', () => {
    expect(texts(releaseIssues(release, data()))).toContain('Track 1: Make a clean version for radio')
  })
  it('needs tracks and a date', () => {
    const t = texts(releaseIssues({ ...release, release_date: null }, data({ tracks: [] })))
    expect(t).toEqual(['Set a release date', 'Add the UPC once your distributor gives you one', 'Add the tracks'])
  })
  it('summarises for the list', () => {
    expect(issueSummary([])).toBe('All set')
    expect(issueSummary(releaseIssues({ ...release, release_date: null }, data({ tracks: [] })))).toBe('3 to fix, 2 before release')
    expect(splitTotal(data().writers)).toBe(100)
  })
})

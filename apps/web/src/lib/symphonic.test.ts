import { describe, expect, it } from 'vitest'
import { parseCsv } from './csv'
import { planSymphonicImport, readSymphonicEarnings, splitArtists } from './symphonic'

const HEADER =
  '"Reporting Period","Label","Release Name","Release Version","Release Artists","UPC Code","Catalogue","Track Title","Mix Version","ISRC Code","Track Artists","Digital Service Provider","Activity Period","Territory","Delivery","Content Type","Sale or Void","Count","Royalty ($US)"'

// Made-up rows in Symphonic's exact layout.
const ROWS = [
  '"JAN-19","Test Label","Sample Riddim","","Various Artists","193872073330","TL1901","Side One","Radio Edit","QZABC1800004","Singer A","Qobuz","January 2019","DEU","Download","Release","Sale","1","0.36"',
  '"JAN-19","Test Label","Sample Riddim","","Various Artists","193872073330","TL1901","Side Two","","QZABC1800005","Singer B","Spotify","January 2019","USA","Streaming","Single","Sale","40","0.10"',
  '"FEB-19","Test Label","Sample Riddim","","Various Artists","193872073330","TL1901","Side One","Radio Edit","QZABC1800004","Singer A","Spotify","February 2019","USA","Streaming","Single","Sale","12","0.03"',
  '"OCT-25","Test Label","Shoes","","Duo Act, Test Label","193872402222","","Shoes","","QZABC2500001","Duo Act, Test Label","TikTok","October 2025","ZAF","UGC","User Generated Content","Sale","900","0.01"',
  '"OCT-25","Test Label","","","","","","","","","","Spotify","October 2025","USA","Streaming","Single","Void","-1","-0.01"',
]
const FILE = [HEADER, ...ROWS].join('\r\n') + '\r\n'

describe('parseCsv', () => {
  it('handles quotes, commas inside quotes, doubled quotes and CRLF', () => {
    expect(parseCsv('a,"b, c","say ""hi"""\r\n1,2,3\r\n')).toEqual([
      ['a', 'b, c', 'say "hi"'],
      ['1', '2', '3'],
    ])
    expect(parseCsv('﻿x,y\n\n1,"line\nbreak"')).toEqual([
      ['x', 'y'],
      ['1', 'line\nbreak'],
    ])
  })
})

describe('splitArtists', () => {
  it('splits the ways distributors list artists', () => {
    expect(splitArtists('Free Speech, Fyba Glass Music')).toEqual(['Free Speech', 'Fyba Glass Music'])
    expect(splitArtists('Fyba & J-Rile')).toEqual(['Fyba', 'J-Rile'])
    expect(splitArtists('Valume ft. Fyba')).toEqual(['Valume', 'Fyba'])
  })
})

describe('Symphonic import plan', () => {
  const records = readSymphonicEarnings(FILE)

  it('refuses files that aren’t earnings reports', () => {
    expect(() => readSymphonicEarnings('date,product\n2026-10-01,actions\n')).toThrow(/Symphonic earnings report/)
  })

  it('collects each release once with its tracks in order', () => {
    const plan = planSymphonicImport(records, { releases: [], recordings: [] }, [])
    expect(plan.releases.map((r) => [r.upc, r.title, r.type, r.tracks.length])).toEqual([
      ['193872073330', 'Sample Riddim', 'riddim', 2],
      ['193872402222', 'Shoes', 'single', 1],
    ])
    expect(plan.releases[0]?.tracks.map((t) => [t.isrc, t.title, t.version, t.primaryArtist])).toEqual([
      ['QZABC1800004', 'Side One', 'Radio Edit', 'Singer A'],
      ['QZABC1800005', 'Side Two', null, 'Singer B'],
    ])
    expect(plan.skipped).toBe(1)
  })

  it('files Various Artists releases under the label, and keeps features', () => {
    const plan = planSymphonicImport(records, { releases: [], recordings: [] }, [])
    expect(plan.releases[0]).toMatchObject({ releaseArtist: 'Test Label', isLabelBrand: true, catalogNumber: 'TL1901' })
    expect(plan.releases[1]?.tracks[0]).toMatchObject({ primaryArtist: 'Duo Act', featured: ['Test Label'] })
  })

  it('only creates artists, releases and tracks that are new', () => {
    const plan = planSymphonicImport(
      records,
      {
        releases: [{ upc: '193872402222' } as never],
        recordings: [{ isrc: 'QZABC2500001' } as never],
      },
      [{ name: 'singer a' }],
    )
    expect(plan.newArtists).toEqual([
      { name: 'Test Label', isLabelBrand: true },
      { name: 'Singer B', isLabelBrand: false },
      { name: 'Duo Act', isLabelBrand: false },
    ])
    expect(plan.newReleases).toBe(1)
    expect(plan.newTracks).toBe(2)
  })
})

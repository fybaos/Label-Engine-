import { describe, expect, it } from 'vitest'
import { buildExport, toCsv, type ExportInput } from './societyExport'

const input: ExportInput = {
  parties: [
    { id: 'p1', name: 'Fyba', legal_name: 'Lathan Jay Allen', kind: 'person', pro: 'BMI', ipi: '00123456789', publisher_name: 'Fyba Music', publisher_ipi: '00987654321' },
    { id: 'p2', name: 'Kim', legal_name: null, kind: 'person', pro: null, ipi: null, publisher_name: null, publisher_ipi: null },
  ],
  works: [
    { id: 'w1-aaaaaaaa', title: 'Hawt Of It', iswc: 'T1234567890', artist_name: 'Fyba' },
    { id: 'w2-bbbbbbbb', title: 'Half Done', iswc: null, artist_name: 'Fyba' },
  ],
  writers: [
    { work_id: 'w1-aaaaaaaa', party_id: 'p1', role: 'composer_lyricist', share: 60 },
    { work_id: 'w1-aaaaaaaa', party_id: 'p2', role: 'lyricist', share: 40 },
    { work_id: 'w2-bbbbbbbb', party_id: 'p1', role: 'composer', share: 50 },
  ],
  recordings: [
    { id: 'r1', work_id: 'w1-aaaaaaaa', title: 'Hawt Of It', version: null, isrc: 'USFYB2700001', duration_seconds: 185, artist_name: 'Fyba', release_title: 'Hawt Of It', release_date: '2027-02-03', upc: '123456789012', label_name: 'Fyba Records' },
    { id: 'r2', work_id: null, title: 'Dub', version: 'Dub', isrc: null, duration_seconds: null, artist_name: 'Fyba', release_title: null, release_date: null, upc: null, label_name: null },
  ],
}

describe('society exports', () => {
  it('writes one MLC row per writer, legal names split', () => {
    const out = buildExport('mlc', input)
    expect(out.rows[0]?.slice(0, 8)).toEqual(['Hawt Of It', 'W1-AAAAA', 'T1234567890', 'Allen', 'Lathan Jay', '00123456789', 'CA', '60'])
    expect(out.rows[0]?.[12]).toBe('USFYB2700001')
    expect(out.rows).toHaveLength(3)
  })

  it('refuses shares that miss 100% and MLC works with no ISRC', () => {
    const fixes = buildExport('mlc', input).issues.filter((i) => i.level === 'fix').map((i) => `${i.title}: ${i.text}`)
    expect(fixes).toEqual(['Half Done: Shares add up to 50%, not 100%', 'Half Done: The MLC needs a recording with an ISRC'])
  })

  it('needs an IPI for every writer at a PRO', () => {
    const fixes = buildExport('pro', input).issues.filter((i) => i.level === 'fix').map((i) => i.text)
    expect(fixes).toContain('Kim has no IPI number')
  })

  it('lists recordings for SoundExchange and skips ones with no ISRC', () => {
    const out = buildExport('soundexchange', input)
    expect(out.rows).toEqual([['USFYB2700001', 'Hawt Of It', '', 'Fyba', 'Hawt Of It', 'Fyba Records', '2027-02-03', '123456789012', '00:03:05']])
    expect(out.issues[0]).toEqual({ level: 'fix', title: 'Dub', text: 'No ISRC' })
  })

  it('quotes CSV cells that need it', () => {
    expect(toCsv(['a', 'b'], [['x, y', 'say "hi"']])).toBe('\uFEFFa,b\r\n"x, y","say ""hi"""\r\n')
  })
})

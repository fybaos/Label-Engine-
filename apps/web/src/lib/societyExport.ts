// Phase 5, rights: files to hand the societies, built from the catalog.
// Each export is a CSV with one row per line the society asks for, plus a
// list of problems. A file with any "fix" problem isn't offered for download,
// because the society would reject it.
//
// Societies change their templates. The headers below follow each one's
// published bulk template as of December 2026; check the column order against
// the society's current template before uploading.

export type ExportKind = 'mlc' | 'pro' | 'soundexchange'

export interface ExportParty {
  id: string
  name: string
  legal_name: string | null
  kind: 'person' | 'company'
  pro: string | null
  ipi: string | null
  publisher_name: string | null
  publisher_ipi: string | null
}

export interface ExportWork {
  id: string
  title: string
  iswc: string | null
  artist_name: string | null
}

export interface ExportWriter {
  work_id: string
  party_id: string
  role: 'composer_lyricist' | 'composer' | 'lyricist' | 'arranger'
  share: number
}

export interface ExportRecording {
  id: string
  work_id: string | null
  title: string
  version: string | null
  isrc: string | null
  duration_seconds: number | null
  artist_name: string
  release_title: string | null
  release_date: string | null
  upc: string | null
  label_name: string | null
}

export interface ExportInput {
  parties: ExportParty[]
  works: ExportWork[]
  writers: ExportWriter[]
  recordings: ExportRecording[]
}

export interface ExportIssue {
  level: 'fix' | 'check'
  title: string
  text: string
}

export interface ExportResult {
  header: string[]
  rows: string[][]
  issues: ExportIssue[]
}

export const EXPORT_LABELS: Record<ExportKind, { name: string; detail: string }> = {
  mlc: { name: 'The MLC', detail: 'Mechanical royalties in the US. One row per writer.' },
  pro: { name: 'BMI, JACAP and other PROs', detail: 'Performance royalties. One row per writer.' },
  soundexchange: { name: 'SoundExchange', detail: 'Digital radio royalties. One row per recording.' },
}

const ROLE_CODE: Record<ExportWriter['role'], string> = {
  composer_lyricist: 'CA',
  composer: 'C',
  lyricist: 'A',
  arranger: 'AR',
}

function splitName(party: ExportParty): { first: string; last: string } {
  const full = (party.legal_name || party.name).trim()
  if (party.kind === 'company') return { first: '', last: full }
  const parts = full.split(/\s+/)
  if (parts.length === 1) return { first: '', last: parts[0] ?? '' }
  return { first: parts.slice(0, -1).join(' '), last: parts[parts.length - 1] ?? '' }
}

function duration(seconds: number | null): string {
  if (!seconds) return ''
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function shareTotal(writers: ExportWriter[]): number {
  return Math.round(writers.reduce((sum, w) => sum + Number(w.share), 0) * 100) / 100
}

function workRows(input: ExportInput, kind: 'mlc' | 'pro'): ExportResult {
  const parties = new Map(input.parties.map((p) => [p.id, p]))
  const issues: ExportIssue[] = []
  const rows: string[][] = []
  const header =
    kind === 'mlc'
      ? ['Primary Title', 'Song Code', 'ISWC', 'Writer Last Name', 'Writer First Name', 'Writer IPI', 'Writer Role', 'Writer Share %', 'Publisher Name', 'Publisher IPI', 'Recording Title', 'Recording Artist', 'ISRC']
      : ['Title', 'ISWC', 'Writer Name', 'Writer IPI', 'Writer Society', 'Role', 'Share %', 'Publisher', 'Publisher IPI', 'Performing Artist', 'ISRC', 'Duration']

  for (const work of input.works) {
    const writers = input.writers.filter((w) => w.work_id === work.id)
    const recordings = input.recordings.filter((r) => r.work_id === work.id)
    if (!writers.length) {
      issues.push({ level: 'fix', title: work.title, text: 'No songwriters' })
      continue
    }
    const total = shareTotal(writers)
    if (total !== 100) issues.push({ level: 'fix', title: work.title, text: `Shares add up to ${total}%, not 100%` })
    if (!work.iswc) issues.push({ level: 'check', title: work.title, text: 'No ISWC yet (the society can assign one)' })
    if (kind === 'mlc' && !recordings.some((r) => r.isrc)) issues.push({ level: 'fix', title: work.title, text: 'The MLC needs a recording with an ISRC' })
    const recording = recordings.find((r) => r.isrc) ?? recordings[0]

    for (const writer of writers) {
      const party = parties.get(writer.party_id)
      if (!party) continue
      if (!party.ipi) issues.push({ level: kind === 'pro' ? 'fix' : 'check', title: work.title, text: `${party.name} has no IPI number` })
      if (kind === 'pro' && !party.pro) issues.push({ level: 'check', title: work.title, text: `${party.name} has no society set` })
      const { first, last } = splitName(party)
      if (kind === 'mlc') {
        rows.push([
          work.title,
          work.id.slice(0, 8).toUpperCase(),
          work.iswc ?? '',
          last,
          first,
          party.ipi ?? '',
          ROLE_CODE[writer.role],
          String(Number(writer.share)),
          party.publisher_name ?? '',
          party.publisher_ipi ?? '',
          recording?.title ?? '',
          recording?.artist_name ?? work.artist_name ?? '',
          recording?.isrc ?? '',
        ])
      } else {
        rows.push([
          work.title,
          work.iswc ?? '',
          `${first} ${last}`.trim(),
          party.ipi ?? '',
          party.pro ?? '',
          ROLE_CODE[writer.role],
          String(Number(writer.share)),
          party.publisher_name ?? '',
          party.publisher_ipi ?? '',
          recording?.artist_name ?? work.artist_name ?? '',
          recording?.isrc ?? '',
          duration(recording?.duration_seconds ?? null),
        ])
      }
    }
  }
  return { header, rows, issues: dedupe(issues) }
}

function soundExchangeRows(input: ExportInput): ExportResult {
  const issues: ExportIssue[] = []
  const header = ['ISRC', 'Track Title', 'Version', 'Featured Artist', 'Album Title', 'Label', 'Release Date', 'UPC', 'Duration']
  const rows: string[][] = []
  for (const r of input.recordings) {
    if (!r.isrc) {
      issues.push({ level: 'fix', title: r.title, text: 'No ISRC' })
      continue
    }
    if (!r.duration_seconds) issues.push({ level: 'check', title: r.title, text: 'No duration' })
    if (!r.release_date) issues.push({ level: 'check', title: r.title, text: 'Not on a dated release' })
    rows.push([r.isrc, r.title, r.version ?? '', r.artist_name, r.release_title ?? '', r.label_name ?? '', r.release_date ?? '', r.upc ?? '', duration(r.duration_seconds)])
  }
  return { header, rows, issues: dedupe(issues) }
}

function dedupe(issues: ExportIssue[]): ExportIssue[] {
  const seen = new Set<string>()
  return issues
    .filter((i) => {
      const key = `${i.level}|${i.title}|${i.text}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .sort((a, b) => (a.level === b.level ? a.title.localeCompare(b.title) : a.level === 'fix' ? -1 : 1))
}

export function buildExport(kind: ExportKind, input: ExportInput): ExportResult {
  return kind === 'soundexchange' ? soundExchangeRows(input) : workRows(input, kind)
}

/** RFC 4180 CSV, with a byte-order mark so Excel reads accents correctly. */
export function toCsv(header: string[], rows: string[][]): string {
  const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  return '\uFEFF' + [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}

// Reads a Symphonic "Earnings Report" CSV and works out which artists,
// releases and tracks it adds to the catalog. Pure: no database calls here.

import { cleanCode, isIsrc, isUpc, type CatalogData, type ReleaseType } from './catalog'
import { csvRecords } from './csv'
import type { Artist } from './types'

export const SYMPHONIC_COLUMNS = [
  'Label', 'Release Name', 'Release Version', 'Release Artists', 'UPC Code', 'Catalogue',
  'Track Title', 'Mix Version', 'ISRC Code', 'Track Artists', 'Activity Period',
] as const

export interface ImportTrack {
  isrc: string
  title: string
  version: string | null
  primaryArtist: string
  featured: string[]
}

export interface ImportRelease {
  upc: string
  title: string
  version: string | null
  catalogNumber: string | null
  labelName: string | null
  releaseArtist: string
  isLabelBrand: boolean
  type: ReleaseType
  tracks: ImportTrack[]
}

export interface ImportPlan {
  releases: ImportRelease[]
  /** Artists the import will create (no match by name on the label yet). */
  newArtists: { name: string; isLabelBrand: boolean }[]
  newReleases: number
  newTracks: number
  skipped: number
}

const VARIOUS = /^various( artists)?$/i

/** "Free Speech, Fyba Glass Music" -> ["Free Speech", "Fyba Glass Music"] */
export function splitArtists(value: string): string[] {
  return value
    .split(/\s*(?:,|&|\bfeat\.?|\bft\.?)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean)
}

function guessType(title: string, trackCount: number, various: boolean): ReleaseType {
  if (/\briddim\b/i.test(title)) return 'riddim'
  if (various) return 'compilation'
  if (trackCount >= 7) return 'album'
  if (trackCount >= 2) return 'ep'
  return 'single'
}

const key = (name: string) => name.trim().toLowerCase()

/** Throws a readable error when the file isn't a Symphonic earnings report. */
export function readSymphonicEarnings(text: string): Record<string, string>[] {
  const { header, records } = csvRecords(text)
  const missing = SYMPHONIC_COLUMNS.filter((c) => !header.includes(c))
  if (missing.length) {
    throw new Error(
      `This doesn’t look like a Symphonic earnings report. Missing columns: ${missing.join(', ')}.`,
    )
  }
  return records
}

export function planSymphonicImport(
  records: Record<string, string>[],
  existing: Pick<CatalogData, 'releases' | 'recordings'>,
  artists: Pick<Artist, 'name'>[],
): ImportPlan {
  const releases = new Map<string, ImportRelease>()
  let skipped = 0

  for (const r of records) {
    const upc = cleanCode(r['UPC Code'])
    const isrc = cleanCode(r['ISRC Code'])
    if (!isUpc(upc) || !isIsrc(isrc) || !r['Release Name'] || !r['Track Title']) {
      skipped++
      continue
    }
    let release = releases.get(upc)
    if (!release) {
      const various = VARIOUS.test(r['Release Artists'] ?? '')
      const releaseArtist = various
        ? r['Label'] || 'Label'
        : (splitArtists(r['Release Artists'] ?? '')[0] ?? r['Label'] ?? 'Unknown artist')
      release = {
        upc,
        title: r['Release Name'] ?? '',
        version: r['Release Version'] || null,
        catalogNumber: r['Catalogue'] || null,
        labelName: r['Label'] || null,
        releaseArtist,
        isLabelBrand: various,
        type: 'single',
        tracks: [],
      }
      releases.set(upc, release)
    }
    if (!release.tracks.some((t) => t.isrc === isrc)) {
      const names = splitArtists(r['Track Artists'] || r['Release Artists'] || release.releaseArtist)
      const primary = VARIOUS.test(names[0] ?? '') ? release.releaseArtist : (names[0] ?? release.releaseArtist)
      release.tracks.push({
        isrc,
        title: r['Track Title'] ?? '',
        version: r['Mix Version'] || null,
        primaryArtist: primary,
        featured: names.filter((n) => key(n) !== key(primary) && !VARIOUS.test(n)),
      })
    }
  }

  for (const release of releases.values()) {
    release.type = guessType(release.title, release.tracks.length, release.isLabelBrand)
  }

  const known = new Set(artists.map((a) => key(a.name)))
  const newArtists: ImportPlan['newArtists'] = []
  const addArtist = (name: string, isLabelBrand: boolean) => {
    if (known.has(key(name))) return
    known.add(key(name))
    newArtists.push({ name, isLabelBrand })
  }
  for (const release of releases.values()) {
    addArtist(release.releaseArtist, release.isLabelBrand)
    for (const t of release.tracks) addArtist(t.primaryArtist, false)
  }

  const haveUpc = new Set(existing.releases.map((r) => r.upc).filter(Boolean))
  const haveIsrc = new Set(existing.recordings.map((r) => r.isrc).filter(Boolean))
  const all = [...releases.values()]
  return {
    releases: all,
    newArtists,
    newReleases: all.filter((r) => !haveUpc.has(r.upc)).length,
    newTracks: new Set(all.flatMap((r) => r.tracks.map((t) => t.isrc)).filter((i) => !haveIsrc.has(i))).size,
    skipped,
  }
}

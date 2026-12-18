// Beats and the licences that sell them (supabase/migrations/20261217000001_beats.sql):
// row shapes, the usual lease and exclusive terms, and the licence wording.
// The wording is built here, once, for the studio and the client's link alike.
import { formatMoney } from './money'

export type LicenceKind = 'lease' | 'exclusive'
export type LicenceStatus = 'draft' | 'issued' | 'signed' | 'void'

export interface Beat {
  id: string
  org_id: string
  title: string
  bpm: number | null
  musical_key: string | null
  genre: string | null
  notes: string | null
  currency: string
  lease_price_cents: number | null
  exclusive_price_cents: number | null
  preview_key: string
  preview_path: string | null
  preview_seconds: number | null
  sold_exclusive_at: string | null
  archived: boolean
  created_at: string
}

/** The terms a licence carries. Fixed once it's issued. */
export interface LicenceTerms {
  kind: LicenceKind
  licensee_name: string
  artist_name: string | null
  song_title: string | null
  currency: string
  price_cents: number
  stream_limit: number | null
  sales_limit: number | null
  video_limit: number | null
  radio: boolean
  live_shows: boolean
  term_years: number | null
  publishing_percent: number
  master_percent: number
  credit_line: string | null
  extra_terms: string | null
  governing_law: string | null
}

export interface Licence extends LicenceTerms {
  id: string
  org_id: string
  beat_id: string
  job_id: string
  status: LicenceStatus
  number: number | null
  issued_at: string | null
  signed_at: string | null
  signed_name: string | null
  voided_at: string | null
  void_reason: string | null
  created_at: string
}

/** What a licence document needs, from the studio's rows or the client link alike. */
export interface LicenceView extends LicenceTerms {
  id: string
  number: number | null
  status: LicenceStatus
  licensor: string
  beat_title: string
  beat_bpm: number | null
  beat_key: string | null
  beat_preview_path?: string | null
  issued_at: string | null
  signed_at: string | null
  signed_name: string | null
  voided_at: string | null
}

export const BEAT_COLUMNS =
  'id, org_id, title, bpm, musical_key, genre, notes, currency, lease_price_cents, exclusive_price_cents, preview_key, preview_path, preview_seconds, sold_exclusive_at, archived, created_at'
export const LICENCE_COLUMNS =
  'id, org_id, beat_id, job_id, kind, status, number, licensee_name, artist_name, song_title, currency, price_cents, stream_limit, sales_limit, video_limit, radio, live_shows, term_years, publishing_percent, master_percent, credit_line, extra_terms, governing_law, issued_at, signed_at, signed_name, voided_at, void_reason, created_at'

export const KIND_LABELS: Record<LicenceKind, string> = {
  lease: 'Lease',
  exclusive: 'Exclusive',
}

export const STATUS_LABELS: Record<LicenceStatus, string> = {
  draft: 'Draft',
  issued: 'Waiting to be signed',
  signed: 'Signed',
  void: 'Void',
}

/** The usual terms, before anything is changed for one deal. */
export const DEFAULT_TERMS: Record<LicenceKind, Omit<LicenceTerms, 'kind' | 'licensee_name' | 'artist_name' | 'song_title' | 'currency' | 'price_cents' | 'credit_line' | 'governing_law' | 'extra_terms'>> = {
  lease: {
    stream_limit: 100_000,
    sales_limit: 2_000,
    video_limit: 1,
    radio: true,
    live_shows: true,
    term_years: 5,
    publishing_percent: 50,
    master_percent: 0,
  },
  exclusive: {
    stream_limit: null,
    sales_limit: null,
    video_limit: null,
    radio: true,
    live_shows: true,
    term_years: null,
    publishing_percent: 50,
    master_percent: 0,
  },
}

/** "L-0007" */
export function licenceLabel(number: number | null | undefined): string {
  return number ? `L-${String(number).padStart(4, '0')}` : 'Draft licence'
}

/** "92 BPM, F#m" */
export function beatMeta(beat: { bpm: number | null; musical_key: string | null; genre?: string | null }): string {
  return [beat.genre, beat.bpm ? `${beat.bpm} BPM` : null, beat.musical_key].filter(Boolean).join(', ')
}

/** Whether a beat can still be licensed, and why not. */
export function beatAvailability(beat: Pick<Beat, 'sold_exclusive_at' | 'archived'>): { open: boolean; text: string } {
  if (beat.sold_exclusive_at) return { open: false, text: 'Sold exclusively' }
  if (beat.archived) return { open: false, text: 'Off the shelf' }
  return { open: true, text: 'For sale' }
}

const count = new Intl.NumberFormat('en-US')

function limitText(limit: number | null, one: string, many: string): string {
  if (limit === null) return `unlimited ${many}`
  return `up to ${count.format(limit)} ${limit === 1 ? one : many}`
}

function percent(value: number): string {
  return `${Number.isInteger(value) ? value : value.toFixed(2).replace(/0$/, '')}%`
}

function longDate(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso))
}

export interface Clause {
  heading: string
  text: string
}

/** The licence in plain English, clause by clause. */
export function licenceClauses(view: LicenceView): Clause[] {
  const exclusive = view.kind === 'exclusive'
  const you = view.artist_name ? `${view.licensee_name}, recording as ${view.artist_name}` : view.licensee_name
  const beat = [view.beat_title, view.beat_bpm ? `${view.beat_bpm} BPM` : null, view.beat_key].filter(Boolean)
  const beatText = beat.length > 1 ? `“${beat[0]}” (${beat.slice(1).join(', ')})` : `“${view.beat_title}”`
  const song = view.song_title ? `a new song called “${view.song_title}”` : 'one new song'
  const clauses: Clause[] = []

  clauses.push({
    heading: 'Who this is between',
    text: `${view.licensor} (“the producer”) and ${you} (“you”).`,
  })
  clauses.push({
    heading: 'The beat',
    text: `${beatText}, produced by the producer. This licence lets you use it in ${song}.`,
  })
  clauses.push({
    heading: 'Price',
    text:
      view.price_cents > 0
        ? `${formatMoney(view.price_cents, view.currency)}, paid in full before the song is released.`
        : 'No fee.',
  })

  if (exclusive) {
    clauses.push({
      heading: 'Exclusive rights',
      text:
        'You get the exclusive right to use the beat. From the date this licence is issued, the producer won’t license or sell it to anyone else and will take it off sale. Licences the producer issued before that date stay valid until they end.',
    })
  } else {
    clauses.push({
      heading: 'A lease, not exclusive',
      text:
        'This is a non-exclusive licence. The producer can keep licensing the beat to others, and can sell it exclusively later. If that happens, this licence stays valid.',
    })
  }

  const uses = [
    `${limitText(view.stream_limit, 'stream', 'streams')} across all platforms`,
    `${limitText(view.sales_limit, 'download or physical copy sold', 'downloads and physical copies sold')}`,
    view.video_limit === 0 ? 'no music videos' : `${limitText(view.video_limit, 'music video', 'music videos')}`,
    view.radio ? 'radio and TV play' : 'no radio or TV play',
    view.live_shows ? 'live shows' : 'no paid live shows',
  ]
  clauses.push({
    heading: 'What you can do',
    text: `Record ${song} over the beat and release it, with ${uses.join('; ')}.`,
  })

  clauses.push({
    heading: 'How long it lasts',
    text: view.term_years
      ? `${view.term_years} year${view.term_years === 1 ? '' : 's'} from the date it’s issued.${exclusive ? '' : ' When a limit is reached or the time runs out, you need a new licence to keep releasing the song.'}`
      : exclusive
        ? 'For as long as copyright in the song lasts.'
        : 'Until one of the limits above is reached. After that, you need a new licence to keep releasing the song.',
  })

  clauses.push({
    heading: 'Who owns what',
    text: exclusive
      ? 'You own the master recording of the new song. The producer is a co-writer of the song (see below) and keeps credit for the beat.'
      : 'You own the master recording of the new song, but not the beat itself. The producer keeps the copyright in the beat.',
  })

  clauses.push({
    heading: 'Songwriting and publishing',
    text: `The producer is a writer of the new song, with ${percent(view.publishing_percent)} of the writer and publishing share. Register the song with your PRO, publisher or Songtrust showing this split.`,
  })

  if (view.master_percent > 0) {
    clauses.push({
      heading: 'Master royalties',
      text: `The producer gets ${percent(view.master_percent)} of what the new recording earns, paid at least twice a year with a statement.`,
    })
  }

  clauses.push({
    heading: 'Credit',
    text: `Credit the producer as “${view.credit_line?.trim() || `Prod. by ${view.licensor}`}” wherever credits are shown, including streaming metadata.`,
  })

  clauses.push({
    heading: 'What you can’t do',
    text:
      'Resell, sublicense or give away the beat on its own; claim you made the beat; or register the beat, or a song built on it, with YouTube Content ID or a similar system without the producer’s written agreement.',
  })

  if (view.extra_terms?.trim()) {
    clauses.push({ heading: 'Also agreed', text: view.extra_terms.trim() })
  }

  clauses.push({
    heading: 'The law',
    text: view.governing_law?.trim()
      ? `This licence is governed by the laws of ${view.governing_law.trim()}.`
      : 'This licence is governed by the laws of the place where the producer is based.',
  })

  return clauses
}

/** "Issued 17 December 2026 by Fyba Glass Music. Signed by Jane Brown on 18 December 2026." */
export function licenceStatusText(view: Pick<LicenceView, 'status' | 'licensor' | 'issued_at' | 'signed_at' | 'signed_name' | 'voided_at'>): string {
  const parts: string[] = []
  if (view.issued_at) parts.push(`Issued ${longDate(view.issued_at)} by ${view.licensor}.`)
  if (view.signed_at) parts.push(`Signed by ${view.signed_name ?? 'the licensee'} on ${longDate(view.signed_at)}.`)
  if (view.voided_at) parts.push(`Voided ${longDate(view.voided_at)}.`)
  if (!parts.length) parts.push('Draft. Nothing is binding until it’s issued and signed.')
  return parts.join(' ')
}

/** A licence row plus its beat, shaped for the licence document. */
export function licenceView(licence: Licence, beat: Pick<Beat, 'title' | 'bpm' | 'musical_key' | 'preview_path'> | undefined, licensor: string): LicenceView {
  return {
    ...licence,
    licensor,
    beat_title: beat?.title ?? 'Beat',
    beat_bpm: beat?.bpm ?? null,
    beat_key: beat?.musical_key ?? null,
    beat_preview_path: beat?.preview_path ?? null,
  }
}

/** Reads a whole-number limit: "" -> null (unlimited), "100,000" -> 100000. */
export function parseLimit(text: string): number | null | 'bad' {
  const trimmed = text.trim().replace(/[,\s]/g, '')
  if (!trimmed || /^unlimited$/i.test(trimmed)) return null
  if (!/^\d+$/.test(trimmed)) return 'bad'
  const n = Number(trimmed)
  return Number.isSafeInteger(n) ? n : 'bad'
}

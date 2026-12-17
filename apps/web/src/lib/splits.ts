// Split sheets (supabase/migrations/20261217000002_split_sheets.sql): row
// shapes, whether a sheet still matches the song's splits, progress text and
// the message that goes with a signing link.
import type { WorkWriter } from './catalog'

export interface SnapshotWriter {
  party_id: string
  name: string
  legal_name: string | null
  role: string
  share: number
  pro: string | null
  ipi: string | null
  publisher: string | null
}

export interface SplitSnapshot {
  work: { title: string; iswc: string | null }
  artist: string | null
  label: string | null
  recordings: { title: string; version: string | null; isrc: string | null }[]
  writers: SnapshotWriter[]
}

export type SheetStatus = 'out' | 'signed' | 'void'

export interface SplitSheet {
  id: string
  work_id: string
  status: SheetStatus
  snapshot: SplitSnapshot
  fingerprint: string
  note: string | null
  sent_at: string
  completed_at: string | null
  voided_at: string | null
  void_reason: string | null
}

export interface SplitSignature {
  id: string
  sheet_id: string
  party_id: string | null
  name: string
  share: number
  viewed_at: string | null
  signed_at: string | null
  signed_name: string | null
  signed_ip: string | null
  declined_at: string | null
  decline_reason: string | null
}

export interface SignerView {
  sheet: Pick<SplitSheet, 'status' | 'snapshot' | 'fingerprint' | 'note' | 'sent_at' | 'completed_at' | 'voided_at' | 'void_reason'>
  me: { name: string; share: number; signed_at: string | null; signed_name: string | null; declined_at: string | null; decline_reason: string | null }
  signers: { name: string; share: number; signed_at: string | null; signed_name: string | null; declined_at: string | null; me: boolean }[]
}

export const SHEET_COLUMNS = 'id, work_id, status, snapshot, fingerprint, note, sent_at, completed_at, voided_at, void_reason'
export const SIGNATURE_COLUMNS =
  'id, sheet_id, party_id, name, share, viewed_at, signed_at, signed_name, signed_ip, declined_at, decline_reason'

export const ROLE_WORDS: Record<string, string> = {
  composer_lyricist: 'Music and lyrics',
  composer: 'Music',
  lyricist: 'Lyrics',
  arranger: 'Arrangement',
}

function key(partyId: string | null, role: string, share: number): string {
  return `${partyId ?? '?'}|${role}|${Number(share).toFixed(2)}`
}

/** True when the song's splits today are exactly the ones on the sheet. */
export function sheetMatches(snapshot: Pick<SplitSnapshot, 'writers'>, writers: readonly Pick<WorkWriter, 'party_id' | 'role' | 'share'>[]): boolean {
  const a = snapshot.writers.map((w) => key(w.party_id, w.role, w.share)).sort()
  const b = writers.map((w) => key(w.party_id, w.role, w.share)).sort()
  return a.length === b.length && a.every((k, i) => k === b[i])
}

/** "2 of 3 signed", "Signed by everyone", "1 declined". */
export function sheetProgress(status: SheetStatus, signatures: readonly Pick<SplitSignature, 'signed_at' | 'declined_at'>[]): string {
  if (status === 'void') return 'Void'
  const signed = signatures.filter((s) => s.signed_at).length
  if (status === 'signed' || (signatures.length && signed === signatures.length)) return 'Signed by everyone'
  const declined = signatures.filter((s) => s.declined_at && !s.signed_at).length
  const base = `${signed} of ${signatures.length} signed`
  return declined ? `${base}, ${declined} declined` : base
}

/** The signing address: #/s/<token>, which opens without signing in. */
export function signingLink(token: string, origin = window.location.origin, path = window.location.pathname): string {
  return `${origin}${path}#/s/${token}`
}

/** A short note to send with a writer's signing link. */
export function signingMessage(input: { writer: string; song: string; share: number; link: string; from: string }): string {
  const first = input.writer.trim().split(/\s+/)[0] || input.writer
  return [
    `Hi ${first}, here’s the split sheet for “${input.song}”. It shows you at ${formatShare(input.share)}.`,
    `Check the splits and sign here (no account needed): ${input.link}`,
    `If anything looks wrong, you can say so on the same page.`,
    `– ${input.from}`,
  ].join('\n\n')
}

/** "50%", "33.33%" */
export function formatShare(share: number): string {
  const n = Number(share)
  return `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0$/, '')}%`
}

/** First 16 characters of the fingerprint, grouped, for printing on the sheet. */
export function shortFingerprint(fingerprint: string): string {
  return (fingerprint.slice(0, 16).match(/.{1,4}/g) ?? []).join(' ').toUpperCase()
}

import { Printer } from 'lucide-react'
import { formatShare, ROLE_WORDS, shortFingerprint, type SplitSnapshot } from '../lib/splits'

export interface SheetSigner {
  name: string
  share: number
  signed_at: string | null
  signed_name: string | null
  declined_at: string | null
}

function when(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso))
}

/** Prints just this sheet. */
export function printSheet(id: string) {
  const target = document.querySelector(`[data-print-id="sheet-${id}"]`)
  if (!target) return window.print()
  target.classList.add('print-target')
  document.body.classList.add('print-one')
  const done = () => {
    target.classList.remove('print-target')
    document.body.classList.remove('print-one')
    window.removeEventListener('afterprint', done)
  }
  window.addEventListener('afterprint', done)
  window.print()
}

export function PrintSheetButton({ id }: { id: string }) {
  return (
    <button type="button" className="btn btn-ghost print:hidden" onClick={() => printSheet(id)}>
      <Printer size={16} aria-hidden="true" /> Print or save as PDF
    </button>
  )
}

/** The split sheet as every writer sees, signs and prints it. */
export function SplitSheetDocument({
  id,
  snapshot,
  fingerprint,
  sentAt,
  signers,
  voided,
}: {
  id: string
  snapshot: SplitSnapshot
  fingerprint: string
  sentAt: string
  signers: SheetSigner[]
  voided: boolean
}) {
  const recordings = snapshot.recordings.filter((r) => r.isrc || r.version)
  return (
    <article data-print-id={`sheet-${id}`}>
      <header className="border-b border-line pb-3">
        <p className="text-sm font-medium text-muted">Split sheet{voided ? ' · Void' : ''}</p>
        <h3 className="mt-1 text-[1.25rem] leading-tight">“{snapshot.work.title}”</h3>
        <p className="mt-1 text-sm text-muted">
          {[snapshot.artist ? `Recorded by ${snapshot.artist}` : null, snapshot.work.iswc ? `ISWC ${snapshot.work.iswc}` : null, snapshot.label]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {recordings.length ? (
          <p className="mt-1 text-sm text-muted">
            {recordings.map((r) => [r.title + (r.version ? ` (${r.version})` : ''), r.isrc ? `ISRC ${r.isrc}` : null].filter(Boolean).join(', ')).join(' · ')}
          </p>
        ) : null}
      </header>
      {voided ? (
        <p className="mt-3 rounded-lg bg-sunken px-3 py-2 text-sm font-medium text-danger">This sheet was replaced or withdrawn and no longer applies.</p>
      ) : null}

      <table className="mt-4 w-full text-left text-[0.9375rem]">
        <thead>
          <tr className="text-sm text-muted">
            <th className="py-1 pr-3 font-medium">Writer</th>
            <th className="py-1 pr-3 font-medium">Wrote</th>
            <th className="hidden py-1 pr-3 font-medium sm:table-cell">PRO and IPI</th>
            <th className="py-1 text-right font-medium">Share</th>
          </tr>
        </thead>
        <tbody>
          {snapshot.writers.map((w, i) => (
            <tr key={i} className="border-t border-line align-top">
              <td className="py-2 pr-3">
                <p className="font-medium">{w.name}</p>
                {w.legal_name && w.legal_name !== w.name ? <p className="text-sm text-muted">{w.legal_name}</p> : null}
                {w.publisher ? <p className="text-sm text-muted">Published by {w.publisher}</p> : null}
              </td>
              <td className="py-2 pr-3">{ROLE_WORDS[w.role] ?? w.role}</td>
              <td className="hidden py-2 pr-3 text-sm sm:table-cell">{[w.pro, w.ipi ? `IPI ${w.ipi}` : null].filter(Boolean).join(', ') || '—'}</td>
              <td className="py-2 text-right tabular-nums">{formatShare(w.share)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="mt-4 text-[0.9375rem]">
        By signing, each writer agrees these are the shares of the song’s songwriting and publishing, and that they’ll register
        the song with their PRO, publisher or Songtrust using these shares. The recording itself (the master) isn’t covered
        here.
      </p>

      <ul className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
        {signers.map((s, i) => (
          <li key={i}>
            <p className="font-medium">
              {s.name} <span className="font-normal text-muted">({formatShare(s.share)})</span>
            </p>
            <p className="text-sm text-muted">
              {s.signed_at
                ? `Signed as “${s.signed_name ?? s.name}”, ${when(s.signed_at)}`
                : s.declined_at
                  ? `Declined, ${when(s.declined_at)}`
                  : 'Not signed yet'}
            </p>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs text-faint">
        Sent {when(sentAt)}. Sheet fingerprint {shortFingerprint(fingerprint)}: any change to the splits makes a different sheet.
      </p>
    </article>
  )
}

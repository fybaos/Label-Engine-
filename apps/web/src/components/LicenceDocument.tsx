import { Printer } from 'lucide-react'
import { KIND_LABELS, licenceClauses, licenceLabel, licenceStatusText, type LicenceView } from '../lib/beats'

/** Prints just this licence: the rest of the page hides while printing. */
export function printLicence(id: string) {
  const target = document.querySelector(`[data-print-id="licence-${id}"]`)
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

export function PrintLicenceButton({ id }: { id: string }) {
  return (
    <button type="button" className="btn btn-ghost print:hidden" onClick={() => printLicence(id)}>
      <Printer size={16} aria-hidden="true" /> Print or save as PDF
    </button>
  )
}

/** The licence itself, as the client reads, signs and prints it. */
export function LicenceDocument({ view }: { view: LicenceView }) {
  const clauses = licenceClauses(view)
  const title = view.kind === 'exclusive' ? 'Exclusive beat licence' : 'Beat lease licence'
  return (
    <article className="licence-doc" data-print-id={`licence-${view.id}`}>
      <header className="border-b border-line pb-3">
        <p className="text-sm font-medium text-muted">
          {licenceLabel(view.number)} · {KIND_LABELS[view.kind]}
          {view.status === 'void' ? ' · Void' : ''}
        </p>
        <h3 className="mt-1 text-[1.25rem] leading-tight">
          {title}: {view.beat_title}
        </h3>
      </header>
      {view.status === 'void' ? (
        <p className="mt-3 rounded-lg bg-sunken px-3 py-2 text-sm font-medium text-danger">
          This licence was voided and no longer applies.
        </p>
      ) : null}
      <ol className="mt-4 grid gap-4">
        {clauses.map((clause, index) => (
          <li key={clause.heading} className="grid gap-0.5">
            <p className="font-semibold">
              {index + 1}. {clause.heading}
            </p>
            <p className="whitespace-pre-line text-[0.9375rem]">{clause.text}</p>
          </li>
        ))}
      </ol>
      <div className="mt-6 grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
        <div>
          <p className="field-label">The producer</p>
          <p className="mt-1 font-medium">{view.licensor}</p>
          <p className="text-sm text-muted">{view.issued_at ? 'Issued, which is the producer’s signature.' : 'Not issued yet.'}</p>
        </div>
        <div>
          <p className="field-label">You</p>
          <p className="mt-1 font-medium">{view.signed_name ?? view.licensee_name}</p>
          <p className="text-sm text-muted">{view.signed_at ? 'Signed by typing their name.' : 'Not signed yet.'}</p>
        </div>
      </div>
      <p className="mt-4 text-sm text-muted">{licenceStatusText(view)}</p>
    </article>
  )
}

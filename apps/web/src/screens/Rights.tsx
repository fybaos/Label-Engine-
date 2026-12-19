// Phase 5, rights: society export files and the contract X-ray.
import { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { BackLink, Button, Dot, ErrorNote, Field, Loading, PageHeader, SectionTitle } from '../components/ui'
import type { CatalogData } from '../lib/catalog'
import { useLoad } from '../lib/hooks'
import { buildExport, EXPORT_LABELS, toCsv, type ExportInput, type ExportKind, type ExportParty } from '../lib/societyExport'
import { db, rows } from '../lib/supabase'
import { xray, type Severity } from '../lib/xray'
import { useWorkspace } from '../workspace'

const KINDS: ExportKind[] = ['mlc', 'pro', 'soundexchange']

function download(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function SocietyExportsPage({ data }: { data: CatalogData }) {
  const { org, artistById } = useWorkspace()
  const [kind, setKind] = useState<ExportKind>('mlc')
  const parties = useLoad<ExportParty[]>(
    async () =>
      rows<ExportParty>(
        await db().from('parties').select('id, name, legal_name, kind, pro, ipi, publisher_name, publisher_ipi').eq('org_id', org.id),
      ),
    `parties:${org.id}`,
  )

  const input = useMemo<ExportInput | null>(() => {
    if (!parties.data) return null
    const releaseOf = new Map<string, (typeof data.releases)[number]>()
    for (const track of data.tracks) {
      const release = data.releases.find((r) => r.id === track.release_id)
      const current = releaseOf.get(track.recording_id)
      if (release && (!current || (release.release_date ?? '9999') < (current.release_date ?? '9999'))) releaseOf.set(track.recording_id, release)
    }
    return {
      parties: parties.data,
      works: data.works.map((w) => ({ id: w.id, title: w.title, iswc: w.iswc, artist_name: w.artist_id ? (artistById.get(w.artist_id)?.name ?? null) : null })),
      writers: data.writers.map((w) => ({ work_id: w.work_id, party_id: w.party_id, role: w.role, share: Number(w.share) })),
      recordings: data.recordings.map((r) => {
        const release = releaseOf.get(r.id)
        return {
          id: r.id,
          work_id: r.work_id,
          title: r.title,
          version: r.version,
          isrc: r.isrc,
          duration_seconds: r.duration_seconds,
          artist_name: artistById.get(r.artist_id)?.name ?? '',
          release_title: release?.title ?? null,
          release_date: release?.release_date ?? null,
          upc: release?.upc ?? null,
          label_name: release?.label_name ?? org.name,
        }
      }),
    }
  }, [parties.data, data, artistById, org.name])

  const result = input ? buildExport(kind, input) : null
  const fixes = result?.issues.filter((i) => i.level === 'fix') ?? []
  const checks = result?.issues.filter((i) => i.level === 'check') ?? []

  return (
    <div>
      <BackLink href="#/catalog">Catalog</BackLink>
      <PageHeader title="Society files" />
      <div className="flex flex-wrap gap-1" role="tablist">
        {KINDS.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={kind === k}
            className={`rounded-full px-3 py-1.5 text-sm font-medium ${kind === k ? 'bg-primary text-on-primary' : 'bg-sunken text-muted hover:text-ink'}`}
            onClick={() => setKind(k)}
          >
            {EXPORT_LABELS[k].name}
          </button>
        ))}
      </div>
      <p className="mt-3 text-sm text-muted">{EXPORT_LABELS[kind].detail}</p>

      {parties.error ? <ErrorNote message={parties.error} /> : null}
      {!result ? (
        <Loading />
      ) : (
        <>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Button
              variant="primary"
              disabled={fixes.length > 0 || result.rows.length === 0}
              onClick={() => download(`${org.slug}-${kind}-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(result.header, result.rows))}
            >
              <Download size={16} aria-hidden="true" /> Download CSV
            </Button>
            <span className="text-sm text-muted tabular-nums">
              {result.rows.length} row{result.rows.length === 1 ? '' : 's'}
              {fixes.length ? ` · ${fixes.length} to fix first` : ''}
            </span>
          </div>

          {fixes.length ? (
            <section className="mt-8">
              <SectionTitle dot="red" title="Fix before sending" count={fixes.length} />
              <ul className="rows">
                {fixes.map((i) => (
                  <li key={`${i.title}${i.text}`} className="py-2">
                    <span className="font-medium">{i.title}</span> <span className="text-muted">· {i.text}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {checks.length ? (
            <section className="mt-8">
              <SectionTitle dot="amber" title="Worth checking" count={checks.length} />
              <ul className="rows">
                {checks.map((i) => (
                  <li key={`${i.title}${i.text}`} className="py-2">
                    <span className="font-medium">{i.title}</span> <span className="text-muted">· {i.text}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <p className="mt-8 text-xs text-faint">Check the column order against the society’s current template before uploading.</p>
        </>
      )}
    </div>
  )
}

const TONE: Record<Severity, 'red' | 'amber' | 'none'> = { high: 'red', medium: 'amber', info: 'none' }

export function ContractXrayPage() {
  const [text, setText] = useState('')
  const [shown, setShown] = useState('')
  const report = useMemo(() => (shown ? xray(shown) : null), [shown])

  return (
    <div>
      <BackLink href="#/catalog">Catalog</BackLink>
      <PageHeader title="Contract check">Paste the contract. It’s read on this device and isn’t saved or sent anywhere.</PageHeader>
      <Field label="Contract text">
        <textarea className="input min-h-48 font-mono text-sm" value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <div className="mt-3 flex gap-2">
        <Button variant="primary" disabled={!text.trim()} onClick={() => setShown(text)}>
          Check it
        </Button>
        {shown ? (
          <Button variant="ghost" onClick={() => (setText(''), setShown(''))}>
            Clear
          </Button>
        ) : null}
      </div>

      {report ? (
        <>
          {report.facts.length ? (
            <section className="mt-10">
              <SectionTitle title="Key terms" />
              <dl className="mt-2 grid gap-x-6 gap-y-1.5 sm:grid-cols-[8rem_1fr]">
                {report.facts.map((f) => (
                  <div key={f.label} className="contents">
                    <dt className="text-muted">{f.label}</dt>
                    <dd>{f.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}
          <section className="mt-10">
            <SectionTitle title="What it does" count={report.findings.length} />
            {report.findings.length ? (
              <ul className="rows">
                {report.findings.map((f) => (
                  <li key={f.id} className="py-3">
                    <p className="flex items-center gap-2 font-medium">
                      <Dot tone={TONE[f.severity]} />
                      {f.title}
                    </p>
                    <p className="mt-0.5 text-[0.9375rem]">{f.meaning}</p>
                    <blockquote className="mt-1.5 border-l-2 border-line pl-3 text-sm text-muted">{f.quote}</blockquote>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-muted">Nothing from the checklist found.</p>
            )}
          </section>
          {report.missing.length ? (
            <section className="mt-10">
              <SectionTitle dot="amber" title="Not mentioned" count={report.missing.length} />
              <ul className="mt-1 grid gap-1">
                {report.missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </section>
          ) : null}
          <p className="mt-10 text-xs text-faint">A checklist to take to your lawyer, not legal advice.</p>
        </>
      ) : null}
    </div>
  )
}

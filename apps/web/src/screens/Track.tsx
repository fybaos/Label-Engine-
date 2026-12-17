import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { PrintSheetButton, SplitSheetDocument } from '../components/SplitSheetDocument'
import { Button, Dot, ErrorNote, Field } from '../components/ui'
import {
  cleanCode,
  CREDIT_ROLE_LABELS,
  formatDuration,
  formatIswc,
  isIpi,
  isIsrc,
  isIswc,
  parseDuration,
  recordingIssues,
  REGISTRATION_STATUS_LABELS,
  SOCIETIES,
  splitTotal,
  WRITER_ROLE_LABELS,
  type CatalogData,
  type CreditRole,
  type Party,
  type Recording,
  type Registration,
  type RegistrationStatus,
  type Release,
  type ReleaseTrack,
  type Society,
  type Work,
  type WriterRole,
} from '../lib/catalog'
import { useAction, useLoad } from '../lib/hooks'
import {
  formatShare,
  SHEET_COLUMNS,
  sheetMatches,
  sheetProgress,
  SIGNATURE_COLUMNS,
  signingLink,
  signingMessage,
  type SplitSheet,
  type SplitSignature,
} from '../lib/splits'
import { db, ok, rows, value } from '../lib/supabase'
import { useWorkspace } from '../workspace'
import { IssueList } from './Catalog'

/** Societies that register recordings (masters); the rest register songs. */
const RECORDING_SOCIETIES: readonly Society[] = ['SoundExchange', 'JAMMS', 'PPL']

interface PanelProps {
  track: ReleaseTrack
  recording: Recording
  release: Release
  data: CatalogData
  canManage: boolean
  onChanged: () => void
}

export function TrackPanel({ track, recording, data, canManage, onChanged }: PanelProps) {
  const work = recording.work_id ? data.works.find((w) => w.id === recording.work_id) : undefined
  const issues = recordingIssues(recording, data)

  return (
    <div className="mb-4 grid gap-7 rounded-xl border border-line bg-sunken p-4 sm:ml-8">
      <IssueList issues={issues} empty="This track has everything it needs." />
      <RecordingSection recording={recording} canManage={canManage} onChanged={onChanged} />
      <SongSection recording={recording} work={work} data={data} canManage={canManage} onChanged={onChanged} />
      <CreditsSection recording={recording} data={data} canManage={canManage} onChanged={onChanged} />
      <RegistrationsSection recording={recording} work={work} data={data} canManage={canManage} onChanged={onChanged} />
      {canManage ? <RemoveFromRelease track={track} onChanged={onChanged} /> : null}
    </div>
  )
}

function SectionHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-3">
      <h3 className="text-[0.9375rem]">{title}</h3>
      {children ? <p className="text-sm text-muted">{children}</p> : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Recording
// ---------------------------------------------------------------------------
function RecordingSection({ recording, canManage, onChanged }: { recording: Recording; canManage: boolean; onChanged: () => void }) {
  const [title, setTitle] = useState(recording.title)
  const [version, setVersion] = useState(recording.version ?? '')
  const [isrc, setIsrc] = useState(recording.isrc ?? '')
  const [duration, setDuration] = useState(formatDuration(recording.duration_seconds))
  const [explicit, setExplicit] = useState(recording.explicit)
  const action = useAction()

  if (!canManage) {
    return (
      <section>
        <SectionHeading title="Recording" />
        <dl className="grid grid-cols-[8rem_1fr] gap-y-1 text-sm">
          <dt className="text-muted">ISRC</dt>
          <dd className="tabular-nums">{recording.isrc ?? 'Not set'}</dd>
          <dt className="text-muted">Length</dt>
          <dd>{formatDuration(recording.duration_seconds) || 'Not set'}</dd>
          <dt className="text-muted">Explicit</dt>
          <dd>{recording.explicit ? 'Yes' : 'No'}</dd>
        </dl>
      </section>
    )
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    const code = cleanCode(isrc)
    const seconds = duration.trim() ? parseDuration(duration) : null
    if (!title.trim()) return action.setError('The track needs a title.')
    if (code && !isIsrc(code)) return action.setError('An ISRC looks like US-ABC-26-00001: 12 letters and numbers.')
    if (duration.trim() && seconds === null) return action.setError('Write the length like 3:05.')
    const done = await action.run(async () => {
      ok(
        await db()
          .from('recordings')
          .update({
            title: title.trim(),
            version: version.trim() || null,
            isrc: code || null,
            duration_seconds: seconds,
            explicit,
          })
          .eq('id', recording.id),
      )
    })
    if (done) onChanged()
  }

  return (
    <section>
      <SectionHeading title="Recording" />
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2" noValidate>
        <Field label="Title">
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
        </Field>
        <Field label="Version">
          <input className="input" value={version} onChange={(e) => setVersion(e.target.value)} maxLength={100} />
        </Field>
        <Field label="ISRC">
          <input className="input uppercase tabular-nums" value={isrc} onChange={(e) => setIsrc(e.target.value)} />
        </Field>
        <Field label="Length" hint="Like 3:05">
          <input className="input tabular-nums" inputMode="numeric" value={duration} onChange={(e) => setDuration(e.target.value)} />
        </Field>
        <label className="flex items-center gap-3 text-sm sm:col-span-2">
          <input type="checkbox" className="check check-box" checked={explicit} onChange={(e) => setExplicit(e.target.checked)} />
          Explicit lyrics
        </label>
        <div className="sm:col-span-2">
          <ErrorNote message={action.error} />
        </div>
        <div className="sm:col-span-2">
          <Button type="submit" variant="quiet" busy={action.busy}>
            Save recording
          </Button>
        </div>
      </form>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Song (composition) and splits
// ---------------------------------------------------------------------------
function SongSection({
  recording,
  work,
  data,
  canManage,
  onChanged,
}: {
  recording: Recording
  work: Work | undefined
  data: CatalogData
  canManage: boolean
  onChanged: () => void
}) {
  const { org } = useWorkspace()
  const action = useAction()

  if (!work) {
    return (
      <section>
        <SectionHeading title="Song and songwriters">No song is linked to this recording yet.</SectionHeading>
        {canManage ? (
          <>
            <Button
              variant="quiet"
              busy={action.busy}
              onClick={() =>
                void action
                  .run(async () => {
                    const created = rows<{ id: string }>(
                      await db()
                        .from('works')
                        .insert({ org_id: org.id, artist_id: recording.artist_id, title: recording.title })
                        .select('id'),
                    )[0]
                    if (created) ok(await db().from('recordings').update({ work_id: created.id }).eq('id', recording.id))
                  })
                  .then((done) => done && onChanged())
              }
            >
              Add the song details
            </Button>
            <ErrorNote message={action.error} />
          </>
        ) : null}
      </section>
    )
  }

  return (
    <section>
      <SectionHeading title="Song and songwriters">
        The composition behind this recording. Splits decide who earns publishing royalties.
      </SectionHeading>
      {canManage ? <WorkForm work={work} onChanged={onChanged} /> : (
        <p className="mb-3 text-sm">
          {work.title}
          {work.iswc ? <span className="tabular-nums text-muted">, ISWC {formatIswc(work.iswc)}</span> : null}
        </p>
      )}
      <WritersEditor work={work} data={data} canManage={canManage} onChanged={onChanged} />
      <SplitSheetSection work={work} data={data} canManage={canManage} />
    </section>
  )
}
// -----------------------------------------------------------------------------
// Split sheet: freeze the splits and get every writer's signature
// -----------------------------------------------------------------------------
interface SheetData {
  sheets: SplitSheet[]
  signatures: SplitSignature[]
}

function SplitSheetSection({ work, data, canManage }: { work: Work; data: CatalogData; canManage: boolean }) {
  const { org } = useWorkspace()
  const sheets = useLoad<SheetData>(async () => {
    const client = db()
    const [sheetRows, signatureRows] = await Promise.all([
      client.from('split_sheets').select(SHEET_COLUMNS).eq('work_id', work.id).order('sent_at', { ascending: false }).limit(20),
      client.from('split_signatures').select(SIGNATURE_COLUMNS).eq('work_id', work.id).limit(200),
    ])
    return { sheets: rows<SplitSheet>(sheetRows), signatures: rows<SplitSignature>(signatureRows) }
  }, work.id)
  const action = useAction()
  const [note, setNote] = useState('')
  const [sending, setSending] = useState(false)
  const writers = data.writers.filter((w) => w.work_id === work.id)
  const total = splitTotal(writers)
  const current = sheets.data?.sheets.find((s) => s.status !== 'void')
  const older = sheets.data?.sheets.filter((s) => s !== current) ?? []
  const matches = current ? sheetMatches(current.snapshot, writers) : false

  async function send(event: FormEvent) {
    event.preventDefault()
    const sent = await action.run(async () => {
      value(await db().rpc('send_split_sheet', { p_work: work.id, p_note: note.trim() || null }))
    })
    if (sent) {
      setSending(false)
      setNote('')
      sheets.reload()
    }
  }

  if (!writers.length && !sheets.data?.sheets.length) return null

  return (
    <div className="mt-6 rounded-xl border border-line p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-semibold">Split sheet</h4>
        {current ? (
          <span className="flex items-center gap-1.5 text-sm text-muted">
            <Dot tone={current.status === 'signed' ? 'green' : 'amber'} />
            {sheetProgress(current.status, sheets.data?.signatures.filter((s) => s.sheet_id === current.id) ?? [])}
          </span>
        ) : null}
      </div>
      {!current ? (
        <p className="mt-1 text-sm text-muted">
          Get every writer to sign off on these splits before release. Each gets their own link; no account needed.
        </p>
      ) : null}
      {current && !matches ? (
        <p className="mt-2 text-sm text-warn">
          The splits changed since this sheet went out. Send a new one so everyone signs what’s true now.
        </p>
      ) : null}
      {sheets.error ? <ErrorNote message={sheets.error} /> : null}

      {current ? (
        <SheetBlock
          sheet={current}
          signatures={sheets.data?.signatures.filter((s) => s.sheet_id === current.id) ?? []}
          canManage={canManage}
          from={org.name}
          onChanged={sheets.reload}
        />
      ) : null}

      {canManage && !sending && (!current || !matches) ? (
        <div className="mt-3">
          <Button variant={current ? 'quiet' : 'primary'} disabled={total !== 100} onClick={() => setSending(true)}>
            {current ? 'Send a new split sheet' : 'Send for signatures'}
          </Button>
          {total !== 100 ? <p className="mt-1 text-sm text-muted">The shares must total 100% first.</p> : null}
        </div>
      ) : null}
      {sending ? (
        <form onSubmit={send} className="mt-3 grid gap-3">
          <Field label="A note for the writers" hint="Optional. Shown at the top of the sheet.">
            <textarea className="input min-h-16" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
          </Field>
          <p className="text-sm text-muted">
            This freezes the splits as they are now{current ? ' and replaces the open sheet' : ''}. You then share each writer’s
            link yourself, by WhatsApp or email.
          </p>
          <ErrorNote message={action.error} />
          <div className="flex gap-2">
            <Button type="submit" variant="primary" busy={action.busy}>
              Freeze and get links
            </Button>
            <Button variant="ghost" onClick={() => setSending(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {older.length ? (
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-medium text-muted">Earlier sheets ({older.length})</summary>
          <ul className="mt-2 grid gap-1 text-sm text-muted">
            {older.map((s) => (
              <li key={s.id}>
                Sent {new Date(s.sent_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}:{' '}
                {s.status === 'void' ? `void${s.void_reason ? ` (${s.void_reason})` : ''}` : 'signed'}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  )
}

interface SigningLink {
  signature_id: string
  name: string
  token: string
  email: string | null
}

function SheetBlock({
  sheet,
  signatures,
  canManage,
  from,
  onChanged,
}: {
  sheet: SplitSheet
  signatures: SplitSignature[]
  canManage: boolean
  from: string
  onChanged: () => void
}) {
  const action = useAction()
  const [links, setLinks] = useState<SigningLink[] | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [voiding, setVoiding] = useState(false)
  const [reason, setReason] = useState('')

  async function showLinks() {
    await action.run(async () => setLinks(value<SigningLink[]>(await db().rpc('split_sheet_links', { p_sheet: sheet.id }))))
  }
  async function voidSheet(event: FormEvent) {
    event.preventDefault()
    const done = await action.run(async () => {
      value(await db().rpc('void_split_sheet', { p_sheet: sheet.id, p_reason: reason.trim() }))
    })
    if (done) onChanged()
  }
  function copy(text: string, label: string) {
    const done = () => {
      setCopied(label)
      window.setTimeout(() => setCopied((c) => (c === label ? null : c)), 2500)
    }
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, () => window.prompt('Copy this:', text))
    else window.prompt('Copy this:', text)
  }

  return (
    <div className="mt-3">
      <ul className="grid gap-1.5">
        {signatures
          .slice()
          .sort((a, b) => b.share - a.share)
          .map((s) => {
            const link = links?.find((l) => l.signature_id === s.id)
            const url = link ? signingLink(link.token) : null
            const message = url ? signingMessage({ writer: s.name, song: sheet.snapshot.work.title, share: s.share, link: url, from }) : ''
            return (
              <li key={s.id} className="text-sm">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Dot tone={s.signed_at ? 'green' : s.declined_at ? 'red' : 'none'} />
                  <span className="font-medium">{s.name}</span>
                  <span className="text-muted">{formatShare(s.share)}</span>
                  <span className="text-muted">
                    {s.signed_at
                      ? `signed ${new Date(s.signed_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`
                      : s.declined_at
                        ? 'says something’s wrong'
                        : s.viewed_at
                          ? 'opened, not signed'
                          : 'not opened yet'}
                  </span>
                  {url && !s.signed_at && sheet.status === 'out' ? (
                    <span className="ml-auto flex flex-wrap gap-1">
                      <button type="button" className="btn btn-ghost px-2 py-1 text-sm" onClick={() => copy(message, s.id)}>
                        {copied === s.id ? 'Copied' : 'Copy message'}
                      </button>
                      <a className="btn btn-ghost px-2 py-1 text-sm" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">
                        WhatsApp
                      </a>
                      {link?.email ? (
                        <a
                          className="btn btn-ghost px-2 py-1 text-sm"
                          href={`mailto:${link.email}?subject=${encodeURIComponent(`Split sheet: ${sheet.snapshot.work.title}`)}&body=${encodeURIComponent(message)}`}
                        >
                          Email
                        </a>
                      ) : null}
                    </span>
                  ) : null}
                </div>
                {s.declined_at && !s.signed_at && s.decline_reason ? (
                  <p className="mt-1 whitespace-pre-line rounded-lg bg-sunken px-3 py-2">“{s.decline_reason}”</p>
                ) : null}
              </li>
            )
          })}
      </ul>

      <details className="mt-3">
        <summary className="cursor-pointer text-sm font-medium text-muted">Read the sheet</summary>
        <div className="mt-3 rounded-xl border border-line p-4">
          <SplitSheetDocument
            id={sheet.id}
            snapshot={sheet.snapshot}
            fingerprint={sheet.fingerprint}
            sentAt={sheet.sent_at}
            signers={signatures.slice().sort((a, b) => b.share - a.share)}
            voided={sheet.status === 'void'}
          />
        </div>
        <div className="mt-2">
          <PrintSheetButton id={sheet.id} />
        </div>
      </details>

      {canManage ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {sheet.status === 'out' && !links ? (
            <Button variant="quiet" busy={action.busy} onClick={() => void showLinks()}>
              Get signing links
            </Button>
          ) : null}
          {!voiding ? (
            <Button variant="ghost" onClick={() => setVoiding(true)}>
              Withdraw this sheet
            </Button>
          ) : null}
        </div>
      ) : null}
      {voiding ? (
        <form onSubmit={voidSheet} className="mt-3 grid gap-3">
          <Field label="Why is it being withdrawn?">
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" variant="danger" busy={action.busy}>
              Withdraw
            </Button>
            <Button variant="ghost" onClick={() => setVoiding(false)}>
              Keep it
            </Button>
          </div>
        </form>
      ) : null}
      <ErrorNote message={action.error} />
    </div>
  )
}


function WorkForm({ work, onChanged }: { work: Work; onChanged: () => void }) {
  const [title, setTitle] = useState(work.title)
  const [iswc, setIswc] = useState(work.iswc ? formatIswc(work.iswc) : '')
  const action = useAction()

  async function save(event: FormEvent) {
    event.preventDefault()
    const code = cleanCode(iswc)
    if (!title.trim()) return action.setError('The song needs a title.')
    if (code && !isIswc(code)) return action.setError('An ISWC looks like T-123.456.789-0.')
    const done = await action.run(async () => {
      ok(await db().from('works').update({ title: title.trim(), iswc: code || null }).eq('id', work.id))
    })
    if (done) onChanged()
  }

  return (
    <form onSubmit={save} className="mb-4 grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end" noValidate>
      <Field label="Song title">
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
      </Field>
      <Field label="ISWC" hint="Assigned after registration.">
        <input className="input uppercase tabular-nums" value={iswc} onChange={(e) => setIswc(e.target.value)} />
      </Field>
      <Button type="submit" variant="quiet" busy={action.busy}>
        Save song
      </Button>
      <div className="sm:col-span-3">
        <ErrorNote message={action.error} />
      </div>
    </form>
  )
}

interface WriterRow {
  party_id: string
  role: WriterRole
  share: string
}

function WritersEditor({ work, data, canManage, onChanged }: { work: Work; data: CatalogData; canManage: boolean; onChanged: () => void }) {
  const saved = data.writers.filter((w) => w.work_id === work.id)
  const parties = new Map(data.parties.map((p) => [p.id, p]))
  const [rowsState, setRowsState] = useState<WriterRow[]>(() =>
    saved.map((w) => ({ party_id: w.party_id, role: w.role, share: String(Number(w.share)) })),
  )
  const [dirty, setDirty] = useState(false)
  const action = useAction()
  const total = Math.round(rowsState.reduce((t, r) => t + (Number(r.share) || 0), 0) * 100) / 100

  if (!canManage) {
    return saved.length ? (
      <ul className="grid gap-1 text-sm">
        {saved.map((w) => (
          <li key={w.id} className="flex justify-between gap-3">
            <span>
              {parties.get(w.party_id)?.name ?? 'Someone'} <span className="text-muted">({WRITER_ROLE_LABELS[w.role]})</span>
            </span>
            <span className="tabular-nums">{Number(w.share)}%</span>
          </li>
        ))}
        <li className="flex justify-between gap-3 border-t border-line pt-1 font-medium">
          <span>Total</span>
          <span className="tabular-nums">{splitTotal(saved)}%</span>
        </li>
      </ul>
    ) : (
      <p className="text-sm text-muted">No songwriters added yet.</p>
    )
  }

  function update(index: number, patch: Partial<WriterRow>) {
    setRowsState((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)))
    setDirty(true)
  }

  async function save() {
    const writers = rowsState.map((r) => ({ party_id: r.party_id, role: r.role, share: Number(r.share) }))
    if (writers.some((w) => !w.party_id)) return action.setError('Pick a person for every row.')
    if (writers.some((w) => !(w.share > 0 && w.share <= 100))) return action.setError('Each share must be more than 0% and at most 100%.')
    if (total > 100) return action.setError(`Shares add up to ${total}%. They can’t go over 100%.`)
    const keys = writers.map((w) => `${w.party_id}:${w.role}`)
    if (new Set(keys).size !== keys.length) return action.setError('The same person is listed twice with the same role.')
    const done = await action.run(async () => {
      ok(await db().rpc('save_work_writers', { p_work: work.id, p_writers: writers }))
    })
    if (done) {
      setDirty(false)
      onChanged()
    }
  }

  return (
    <div>
      {rowsState.length ? (
        <ul className="grid gap-2">
          {rowsState.map((row, index) => (
            <li key={index} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_10rem_6rem_auto] sm:items-center">
              <PartySelect
                value={row.party_id}
                parties={data.parties}
                onChange={(id) => update(index, { party_id: id })}
                onCreated={(id) => {
                  update(index, { party_id: id })
                  onChanged()
                }}
                label="Songwriter"
              />
              <select
                className="input input-sm order-3 sm:order-none"
                value={row.role}
                onChange={(e) => update(index, { role: e.target.value as WriterRole })}
                aria-label="Wrote"
              >
                {(Object.keys(WRITER_ROLE_LABELS) as WriterRole[]).map((r) => (
                  <option key={r} value={r}>
                    {WRITER_ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
              <label className="order-4 flex items-center gap-1 sm:order-none">
                <input
                  className="input input-sm w-20 text-right tabular-nums"
                  inputMode="decimal"
                  value={row.share}
                  onChange={(e) => update(index, { share: e.target.value })}
                  aria-label="Share in percent"
                />
                <span className="text-sm text-muted">%</span>
              </label>
              <button
                type="button"
                className="order-2 grid h-8 w-8 place-content-center rounded-md text-muted hover:bg-hover hover:text-ink sm:order-none"
                onClick={() => {
                  setRowsState((prev) => prev.filter((_, i) => i !== index))
                  setDirty(true)
                }}
                aria-label="Remove this songwriter"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">No songwriters added yet.</p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          onClick={() => {
            const remaining = Math.max(0, Math.round((100 - total) * 100) / 100)
            setRowsState((prev) => [...prev, { party_id: '', role: 'composer_lyricist', share: remaining ? String(remaining) : '' }])
            setDirty(true)
          }}
        >
          Add a songwriter
        </Button>
        <span className={`ml-auto text-sm font-medium tabular-nums ${total === 100 ? 'text-ok' : 'text-warn'}`}>Total {total}%</span>
        {dirty ? (
          <Button variant="primary" onClick={() => void save()} busy={action.busy}>
            Save splits
          </Button>
        ) : null}
      </div>
      <ErrorNote message={action.error} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// People picker with "add a new person"
// ---------------------------------------------------------------------------
function PartySelect({
  value,
  parties,
  onChange,
  onCreated,
  label,
}: {
  value: string
  parties: Party[]
  onChange: (id: string) => void
  onCreated: (id: string) => void
  label: string
}) {
  const [creating, setCreating] = useState(false)
  if (creating) {
    return (
      <NewPartyForm
        onCancel={() => setCreating(false)}
        onCreated={(id) => {
          setCreating(false)
          onCreated(id)
        }}
      />
    )
  }
  return (
    <select
      className="input input-sm"
      value={value}
      aria-label={label}
      onChange={(e) => (e.target.value === '__new' ? setCreating(true) : onChange(e.target.value))}
    >
      <option value="">Pick a person</option>
      {parties.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
          {p.pro ? ` (${p.pro})` : ''}
        </option>
      ))}
      <option value="__new">+ Add a new person…</option>
    </select>
  )
}

function NewPartyForm({ onCancel, onCreated }: { onCancel: () => void; onCreated: (id: string) => void }) {
  const { org } = useWorkspace()
  const [name, setName] = useState('')
  const [pro, setPro] = useState('')
  const [ipi, setIpi] = useState('')
  const action = useAction()

  async function create(event?: FormEvent) {
    event?.preventDefault()
    const code = cleanCode(ipi)
    if (!name.trim()) return action.setError('Enter their name as it should appear in credits.')
    if (code && !isIpi(code)) return action.setError('An IPI number is 9 to 11 digits.')
    let created: string | undefined
    const done = await action.run(async () => {
      created = rows<{ id: string }>(
        await db()
          .from('parties')
          .insert({ org_id: org.id, name: name.trim(), pro: pro || null, ipi: code || null })
          .select('id'),
      )[0]?.id
    })
    if (done && created) onCreated(created)
  }

  return (
    <div className="grid gap-2 rounded-lg border border-line-strong bg-raised p-3 sm:col-span-full">
      <div className="grid gap-2 sm:grid-cols-[1fr_9rem_9rem]">
        <input
          className="input input-sm"
          placeholder="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label="Name"
          autoFocus
          onKeyDown={(e) => e.key === 'Enter' && void create()}
        />
        <select className="input input-sm" value={pro} onChange={(e) => setPro(e.target.value)} aria-label="PRO">
          <option value="">PRO unknown</option>
          {SOCIETIES.filter((s) => !['MLC', 'SoundExchange', 'JAMMS', 'PPL', 'Songtrust'].includes(s)).map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <input
          className="input input-sm tabular-nums"
          placeholder="IPI (optional)"
          inputMode="numeric"
          value={ipi}
          onChange={(e) => setIpi(e.target.value)}
          aria-label="IPI number"
        />
      </div>
      <div className="flex gap-2">
        <Button variant="primary" onClick={() => void create()} busy={action.busy} className="min-h-[2.125rem]">
          Add person
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      <ErrorNote message={action.error} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Credits
// ---------------------------------------------------------------------------
function CreditsSection({ recording, data, canManage, onChanged }: { recording: Recording; data: CatalogData; canManage: boolean; onChanged: () => void }) {
  const { org } = useWorkspace()
  const credits = data.credits.filter((c) => c.recording_id === recording.id)
  const parties = new Map(data.parties.map((p) => [p.id, p]))
  const [partyId, setPartyId] = useState('')
  const [role, setRole] = useState<CreditRole>('producer')
  const [detail, setDetail] = useState('')
  const action = useAction()

  async function add(event: FormEvent) {
    event.preventDefault()
    if (!partyId) return action.setError('Pick who to credit.')
    const done = await action.run(async () => {
      ok(
        await db()
          .from('credits')
          .insert({ org_id: org.id, recording_id: recording.id, party_id: partyId, role, detail: detail.trim() || null }),
      )
    })
    if (done) {
      setPartyId('')
      setDetail('')
      onChanged()
    }
  }

  async function remove(id: string) {
    const done = await action.run(async () => {
      ok(await db().from('credits').delete().eq('id', id))
    })
    if (done) onChanged()
  }

  return (
    <section>
      <SectionHeading title="Credits">Producers, engineers and featured artists. Credits also decide who SoundExchange can pay.</SectionHeading>
      {credits.length ? (
        <ul className="rows mb-3">
          {credits.map((c) => (
            <li key={c.id} className="flex items-center gap-3 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate">
                {parties.get(c.party_id)?.name ?? 'Someone'}{' '}
                <span className="text-muted">
                  {CREDIT_ROLE_LABELS[c.role]}
                  {c.detail ? `, ${c.detail}` : ''}
                </span>
              </span>
              {canManage ? (
                <button
                  type="button"
                  className="grid h-8 w-8 place-content-center rounded-md text-muted hover:bg-hover hover:text-ink"
                  onClick={() => void remove(c.id)}
                  aria-label={`Remove credit for ${parties.get(c.party_id)?.name ?? 'this person'}`}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-3 text-sm text-muted">No credits yet.</p>
      )}
      {canManage ? (
        <form onSubmit={add} className="grid gap-2 sm:grid-cols-[1fr_11rem_9rem_auto] sm:items-center" noValidate>
          <PartySelect
            value={partyId}
            parties={data.parties}
            onChange={setPartyId}
            onCreated={(id) => {
              setPartyId(id)
              onChanged()
            }}
            label="Person to credit"
          />
          <select className="input input-sm" value={role} onChange={(e) => setRole(e.target.value as CreditRole)} aria-label="Credit">
            {(Object.keys(CREDIT_ROLE_LABELS) as CreditRole[]).map((r) => (
              <option key={r} value={r}>
                {CREDIT_ROLE_LABELS[r]}
              </option>
            ))}
          </select>
          <input
            className="input input-sm"
            placeholder="Instrument or note"
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
            maxLength={80}
            aria-label="Instrument or note"
          />
          <Button type="submit" variant="quiet" busy={action.busy} className="min-h-[2.125rem]">
            Add credit
          </Button>
        </form>
      ) : null}
      <ErrorNote message={action.error} />
    </section>
  )
}

// ---------------------------------------------------------------------------
// Registrations
// ---------------------------------------------------------------------------
function RegistrationsSection({
  recording,
  work,
  data,
  canManage,
  onChanged,
}: {
  recording: Recording
  work: Work | undefined
  data: CatalogData
  canManage: boolean
  onChanged: () => void
}) {
  const { org } = useWorkspace()
  const regs = data.registrations.filter((r) => r.recording_id === recording.id || (work && r.work_id === work.id))
  const tracked = new Set(regs.map((r) => r.society))
  const available = useMemo(
    () => SOCIETIES.filter((s) => !tracked.has(s) && (work || RECORDING_SOCIETIES.includes(s))),
    [tracked, work],
  )
  const [society, setSociety] = useState<Society | ''>('')
  const action = useAction()

  async function track(event: FormEvent) {
    event.preventDefault()
    if (!society) return action.setError('Pick a society or admin.')
    const forRecording = RECORDING_SOCIETIES.includes(society)
    const done = await action.run(async () => {
      ok(
        await db()
          .from('registrations')
          .insert({
            org_id: org.id,
            society,
            work_id: forRecording ? null : (work?.id ?? null),
            recording_id: forRecording ? recording.id : null,
          }),
      )
    })
    if (done) {
      setSociety('')
      onChanged()
    }
  }

  return (
    <section>
      <SectionHeading title="Registrations">
        Where this song and recording are registered to collect royalties. Fyba OS tracks the filing; the society&rsquo;s own
        portal or template is where it&rsquo;s filed.
      </SectionHeading>
      {regs.length ? (
        <ul className="rows mb-3">
          {regs.map((r) => (
            <RegistrationRow key={r.id} registration={r} canManage={canManage} onChanged={onChanged} />
          ))}
        </ul>
      ) : (
        <p className="mb-3 text-sm text-muted">Nothing tracked yet.</p>
      )}
      {canManage && available.length ? (
        <form onSubmit={track} className="flex flex-wrap items-center gap-2" noValidate>
          <select className="input input-sm w-auto" value={society} onChange={(e) => setSociety(e.target.value as Society)} aria-label="Society or admin">
            <option value="">Add a society or admin…</option>
            {available.map((s) => (
              <option key={s} value={s}>
                {s}
                {RECORDING_SOCIETIES.includes(s) ? ' (recording)' : ' (song)'}
              </option>
            ))}
          </select>
          <Button type="submit" variant="quiet" busy={action.busy} className="min-h-[2.125rem]">
            Track it
          </Button>
        </form>
      ) : null}
      <ErrorNote message={action.error} />
    </section>
  )
}

function RegistrationRow({ registration, canManage, onChanged }: { registration: Registration; canManage: boolean; onChanged: () => void }) {
  const [reference, setReference] = useState(registration.reference ?? '')
  const action = useAction()

  async function patch(values: Partial<Registration>) {
    const done = await action.run(async () => {
      ok(await db().from('registrations').update(values).eq('id', registration.id))
    })
    if (done) onChanged()
  }

  const scope = registration.recording_id ? 'Recording' : 'Song'
  if (!canManage) {
    return (
      <li className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
        <span>
          {registration.society} <span className="text-muted">({scope.toLowerCase()})</span>
        </span>
        <span className="text-muted">
          {REGISTRATION_STATUS_LABELS[registration.status]}
          {registration.reference ? `, ref ${registration.reference}` : ''}
        </span>
      </li>
    )
  }

  return (
    <li className="grid gap-2 py-2.5 sm:grid-cols-[9rem_10rem_1fr] sm:items-center">
      <span className="text-sm font-medium">
        {registration.society} <span className="font-normal text-muted">({scope.toLowerCase()})</span>
      </span>
      <select
        className="input input-sm"
        value={registration.status}
        onChange={(e) => {
          const status = e.target.value as RegistrationStatus
          const today = new Date().toISOString().slice(0, 10)
          void patch({
            status,
            ...(status === 'submitted' && !registration.submitted_on ? { submitted_on: today } : {}),
          })
        }}
        aria-label={`${registration.society} status`}
        disabled={action.busy}
      >
        {(Object.keys(REGISTRATION_STATUS_LABELS) as RegistrationStatus[]).map((s) => (
          <option key={s} value={s}>
            {REGISTRATION_STATUS_LABELS[s]}
          </option>
        ))}
      </select>
      <div className="flex flex-wrap items-center gap-3">
        <input
          className="input input-sm min-w-0 flex-1"
          placeholder="Reference number"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
          onBlur={() => reference.trim() !== (registration.reference ?? '') && void patch({ reference: reference.trim() || null })}
          maxLength={80}
          aria-label={`${registration.society} reference number`}
        />
        {registration.society === 'SoundExchange' ? (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="check check-box"
              checked={registration.lod_on_file}
              onChange={(e) => void patch({ lod_on_file: e.target.checked })}
            />
            Letter of direction on file
          </label>
        ) : null}
      </div>
      <div className="sm:col-span-3">
        <ErrorNote message={action.error} />
      </div>
    </li>
  )
}

function RemoveFromRelease({ track, onChanged }: { track: ReleaseTrack; onChanged: () => void }) {
  const [confirm, setConfirm] = useState(false)
  const action = useAction()
  async function remove() {
    const done = await action.run(async () => {
      ok(await db().from('release_tracks').delete().eq('id', track.id))
    })
    if (done) onChanged()
  }
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
      {confirm ? (
        <>
          <span className="text-sm">Take this track off the release? The recording, its splits and credits stay in your catalog.</span>
          <Button variant="danger" onClick={() => void remove()} busy={action.busy}>
            Take it off
          </Button>
          <Button variant="ghost" onClick={() => setConfirm(false)}>
            Keep it
          </Button>
        </>
      ) : (
        <Button variant="ghost" onClick={() => setConfirm(true)}>
          Remove from this release
        </Button>
      )}
      <ErrorNote message={action.error} />
    </div>
  )
}

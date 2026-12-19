// Phase 10, protection: tracing a leaked copy back to whose it was, takedown
// cases with a sealed evidence log, and the crisis switch.
import { useMemo, useState, type FormEvent } from 'react'
import { Copy } from 'lucide-react'
import { BackLink, Button, Dot, Empty, ErrorNote, Field, Loading, PageHeader, SectionTitle } from '../components/ui'
import { useAction, useLoad } from '../lib/hooks'
import { sha256Hex } from '../lib/network'
import { decodeAudioFile } from '../lib/preview'
import { formatWhen } from '../lib/studio'
import { db, ok, rows, value } from '../lib/supabase'
import {
  CASE_COLUMNS,
  CASE_KIND_LABELS,
  CASE_STATUS_LABELS,
  EVIDENCE_COLUMNS,
  PLATFORM_LABELS,
  noticeText,
  shortHash,
  type CaseKind,
  type CasePlatform,
  type CaseStatus,
  type Evidence,
  type OrgControls,
  type TakedownCase,
} from '../lib/takedown'
import { deviceTimeZone } from '../lib/time'
import { mixDown, traceLeak, type TraceResult } from '../lib/tracemark'
import { useWorkspace } from '../workspace'
import type { NetworkData } from './Network'

export function TracePage({ data }: { data: NetworkData }) {
  const [packId, setPackId] = useState(data.packs[0]?.id ?? '')
  const tracks = data.tracks.filter((t) => t.pack_id === packId)
  const [trackId, setTrackId] = useState('')
  const [original, setOriginal] = useState<File | null>(null)
  const [leak, setLeak] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<(TraceResult & { names: Map<string, string> }) | null>(null)
  const track = tracks.find((t) => t.id === trackId) ?? tracks[0]

  async function run() {
    if (!track || !original || !leak) return
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      if (track.file_sha256 && (await sha256Hex(original)) !== track.file_sha256) {
        throw new Error(`That isn’t the original file used for “${track.title}”.`)
      }
      const sends = data.sends.filter((s) => s.pack_id === packId && data.files.some((f) => f.send_id === s.id && f.track_id === track.id))
      if (!sends.length) throw new Error('No copies of this track were sent.')
      const [a, b] = await Promise.all([decodeAudioFile(original), decodeAudioFile(leak)])
      const names = new Map(sends.map((s) => [s.mark_code, data.contacts.find((c) => c.id === s.contact_id)?.name ?? 'Removed contact']))
      const traced = traceLeak(mixDown(a.channels), mixDown(b.channels), sends.map((s) => s.mark_code), Math.round(a.sampleRate * 2))
      setResult({ ...traced, names })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <BackLink href="#/network/packs">DJ packs</BackLink>
      <PageHeader title="Trace a leak">Both files are read on this device. Nothing is uploaded.</PageHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Pack">
          <select className="input" value={packId} onChange={(e) => (setPackId(e.target.value), setTrackId(''), setResult(null))}>
            {data.packs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Track">
          <select className="input" value={track?.id ?? ''} onChange={(e) => (setTrackId(e.target.value), setResult(null))}>
            {tracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Your original">
          <input className="input" type="file" accept="audio/*" onChange={(e) => setOriginal(e.target.files?.[0] ?? null)} />
        </Field>
        <Field label="The leaked file">
          <input className="input" type="file" accept="audio/*,video/*" onChange={(e) => setLeak(e.target.files?.[0] ?? null)} />
        </Field>
      </div>
      <div className="mt-4">
        <Button variant="primary" busy={busy} disabled={!track || !original || !leak} onClick={() => void run()}>
          {busy ? 'Checking…' : 'Trace it'}
        </Button>
      </div>
      <div className="mt-3">
        <ErrorNote message={error} />
      </div>
      {result ? (
        <section className="mt-8">
          {result.match ? (
            <p className="flex items-center gap-2 text-xl font-semibold">
              <Dot tone="red" />
              {result.names.get(result.match)}’s copy
            </p>
          ) : (
            <p className="text-xl font-semibold">No copy matches</p>
          )}
          <p className="mt-1 text-sm text-muted">
            {result.match
              ? `Code ${result.match}. A score far above the rest means a match; chance stays under 5.`
              : 'It may be from before the pack, a different mix, or too short or too heavily changed to read.'}
          </p>
          <ul className="rows mt-4">
            {result.scores.slice(0, 6).map((s) => (
              <li key={s.code} className="flex items-center gap-4 py-2">
                <span className="min-w-0 flex-1">{result.names.get(s.code)}</span>
                <span className="font-mono text-sm text-muted">{s.code}</span>
                <span className="w-14 text-right tabular-nums">{s.score.toFixed(1)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

// -----------------------------------------------------------------------------
// The Protect screen: crisis switch and takedown cases
// -----------------------------------------------------------------------------
export function ProtectScreen({ params }: { params: string[] }) {
  const { me, org } = useWorkspace()
  const data = useLoad(async () => {
    const client = db()
    const [controls, cases, evidence] = await Promise.all([
      client.from('org_controls').select('org_id, crisis_on, crisis_reason, crisis_started_at').eq('org_id', org.id).maybeSingle(),
      client.from('takedown_cases').select(CASE_COLUMNS).eq('org_id', org.id).order('created_at', { ascending: false }),
      client.from('case_evidence').select(EVIDENCE_COLUMNS).eq('org_id', org.id).order('id'),
    ])
    return { controls: value<OrgControls | null>(controls), cases: rows<TakedownCase>(cases), evidence: rows<Evidence>(evidence) }
  }, org.id)
  const sees = me.role === 'label_admin' || me.role === 'artist_manager' || me.role === 'compliance_legal'
  if (!sees) return <Empty title="Protection is for label admins and managers" />
  if (!data.data) return data.error ? <ErrorNote message={data.error} /> : <Loading />
  const runs = me.role === 'label_admin' || me.role === 'artist_manager'
  if (params[0]) {
    const found = data.data.cases.find((c) => c.id === params[0])
    if (!found) return data.loading ? <Loading /> : <Empty title="This case isn’t here" />
    return <CasePage item={found} evidence={data.data.evidence.filter((e) => e.case_id === found.id)} runs={runs} reload={data.reload} />
  }
  return (
    <div>
      <PageHeader title="Protect" />
      <CrisisCard controls={data.data.controls} admin={me.role === 'label_admin'} reload={data.reload} />
      <Cases cases={data.data.cases} runs={runs} reload={data.reload} />
      <p className="mt-10 text-sm">
        <a className="font-medium underline underline-offset-2" href="#/network/trace">
          Trace a leaked copy
        </a>
      </p>
    </div>
  )
}

function CrisisCard({ controls, admin, reload }: { controls: OrgControls | null; admin: boolean; reload: () => void }) {
  const { org } = useWorkspace()
  const action = useAction()
  const [reason, setReason] = useState('')
  const [arming, setArming] = useState(false)
  const on = controls?.crisis_on ?? false

  async function flip(next: boolean) {
    const done = await action.run(async () => {
      const result = await db().rpc('set_crisis', { p_org: org.id, p_on: next, p_reason: next ? reason : null })
      if (result.error) throw result.error
    })
    if (done) {
      setArming(false)
      setReason('')
      reload()
    }
  }

  return (
    <section className={`rounded-2xl p-5 ${on ? 'bg-[color-mix(in_oklab,var(--dot-red)_14%,transparent)]' : 'bg-sunken'}`}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex items-center gap-2 font-semibold">
          <Dot tone={on ? 'red' : 'none'} />
          {on ? 'Crisis mode is on' : 'Crisis switch'}
        </span>
        {admin ? (
          on ? (
            <Button variant="quiet" className="ml-auto" busy={action.busy} onClick={() => void flip(false)}>
              Turn off
            </Button>
          ) : !arming ? (
            <Button variant="danger" className="ml-auto" onClick={() => setArming(true)}>
              Freeze everything
            </Button>
          ) : null
        ) : null}
      </div>
      <p className="mt-1 text-sm text-muted">
        {on ? `${controls?.crisis_reason ?? ''} DJ pack links and posting are paused.` : 'Pauses DJ pack links and posting at once.'}
      </p>
      {arming ? (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Field label="What’s happening" className="min-w-64 flex-1">
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="Album leaked" />
          </Field>
          <Button variant="danger" busy={action.busy} onClick={() => void flip(true)}>
            Freeze
          </Button>
          <Button variant="ghost" onClick={() => setArming(false)}>
            Cancel
          </Button>
        </div>
      ) : null}
      <ErrorNote message={action.error} />
    </section>
  )
}

const KINDS = Object.keys(CASE_KIND_LABELS) as CaseKind[]
const PLATFORMS = Object.keys(PLATFORM_LABELS) as CasePlatform[]
const STATUSES = Object.keys(CASE_STATUS_LABELS) as CaseStatus[]

function Cases({ cases, runs, reload }: { cases: TakedownCase[]; runs: boolean; reload: () => void }) {
  const { org } = useWorkspace()
  const action = useAction()
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<CaseKind>('leak')
  const [platform, setPlatform] = useState<CasePlatform>('youtube')
  const [url, setUrl] = useState('')

  async function add(event: FormEvent) {
    event.preventDefault()
    if (!title.trim()) return action.setError('Name the case.')
    if (url && !/^https?:\/\/\S+$/.test(url.trim())) return action.setError('The address should start with https://')
    let id = ''
    const done = await action.run(async () => {
      const result = await db()
        .from('takedown_cases')
        .insert({ org_id: org.id, title: title.trim(), kind, platform, infringing_url: url.trim() || null })
        .select('id')
        .single()
      if (result.error) throw result.error
      id = (result.data as { id: string }).id
      if (url.trim()) ok(await db().from('case_evidence').insert({ org_id: org.id, case_id: id, kind: 'link', url: url.trim() }))
    })
    if (done) {
      reload()
      window.location.hash = `/protect/${id}`
    }
  }

  return (
    <section className="mt-10">
      <SectionTitle
        title="Takedowns"
        count={cases.length}
        action={
          runs && !adding ? (
            <Button variant="ghost" onClick={() => setAdding(true)}>
              New case
            </Button>
          ) : null
        }
      />
      {adding ? (
        <form onSubmit={add} className="mt-2 grid gap-3 rounded-xl bg-sunken p-4 sm:grid-cols-2">
          <Field label="What" className="sm:col-span-2">
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder="Hawt Of It leaked on YouTube" />
          </Field>
          <Field label="Type">
            <select className="input" value={kind} onChange={(e) => setKind(e.target.value as CaseKind)}>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {CASE_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Where">
            <select className="input" value={platform} onChange={(e) => setPlatform(e.target.value as CasePlatform)}>
              {PLATFORMS.map((k) => (
                <option key={k} value={k}>
                  {PLATFORM_LABELS[k]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Address" className="sm:col-span-2">
            <input className="input" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={1000} placeholder="https://" />
          </Field>
          <ErrorNote message={action.error} />
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" variant="primary" busy={action.busy}>
              Open case
            </Button>
            <Button variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      {cases.length ? (
        <ul className="rows mt-2">
          {cases.map((c) => (
            <li key={c.id}>
              <a href={`#/protect/${c.id}`} className="flex items-center gap-4 py-3 hover:bg-hover">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{c.title}</span>
                  <span className="block text-sm text-muted">
                    {CASE_KIND_LABELS[c.kind]} · {PLATFORM_LABELS[c.platform]}
                  </span>
                </span>
                <span className="flex items-center gap-2 text-sm text-muted">
                  <Dot tone={c.status === 'removed' ? 'green' : c.status === 'open' || c.status === 'refused' ? 'amber' : 'none'} />
                  {CASE_STATUS_LABELS[c.status]}
                </span>
              </a>
            </li>
          ))}
        </ul>
      ) : !adding ? (
        <p className="mt-2 text-muted">None.</p>
      ) : null}
    </section>
  )
}

function CasePage({ item, evidence, runs, reload }: { item: TakedownCase; evidence: Evidence[]; runs: boolean; reload: () => void }) {
  const { org, me } = useWorkspace()
  const action = useAction()
  const zone = useMemo(deviceTimeZone, [])
  const [note, setNote] = useState('')
  const [link, setLink] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [verified, setVerified] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const notice = noticeText({ rightsHolder: org.name, contactName: '', work: item.title, infringingUrl: item.infringing_url ?? '[address]', kind: item.kind })

  async function addEvidence(event: FormEvent) {
    event.preventDefault()
    if (!note.trim() && !link.trim() && !file) return action.setError('Add a note, a link or a file.')
    if (link && !/^https?:\/\/\S+$/.test(link.trim())) return action.setError('The link should start with https://')
    const done = await action.run(async () => {
      if (file) {
        const sha = await sha256Hex(file)
        const path = `${item.id}/${crypto.randomUUID()}/${file.name.replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 80)}`
        const up = await db().storage.from('evidence').upload(path, file, { upsert: false, contentType: file.type || undefined })
        if (up.error) throw up.error
        ok(await db().from('case_evidence').insert({ org_id: org.id, case_id: item.id, kind: 'file', storage_path: path, file_name: file.name.slice(0, 200), file_sha256: sha, note: null }))
      }
      if (link.trim()) ok(await db().from('case_evidence').insert({ org_id: org.id, case_id: item.id, kind: 'link', url: link.trim() }))
      if (note.trim()) ok(await db().from('case_evidence').insert({ org_id: org.id, case_id: item.id, kind: 'note', note: note.trim() }))
    })
    if (done) {
      setNote('')
      setLink('')
      setFile(null)
      setVerified(null)
      reload()
    }
  }

  async function verify() {
    await action.run(async () => {
      const broken = value<number | null>(await db().rpc('verify_case_evidence', { p_case: item.id }))
      setVerified(broken === null ? 'Intact: nothing has been changed or removed.' : `Broken at item ${broken}.`)
    })
  }

  async function setStatus(status: CaseStatus) {
    const done = await action.run(async () => ok(await db().from('takedown_cases').update({ status }).eq('id', item.id)))
    if (done) reload()
  }

  async function open(e: Evidence) {
    await action.run(async () => {
      const signed = await db().storage.from('evidence').createSignedUrl(e.storage_path!, 300)
      if (signed.error) throw signed.error
      window.open(signed.data.signedUrl, '_blank', 'noopener')
    })
  }

  return (
    <div>
      <BackLink href="#/protect">Protect</BackLink>
      <PageHeader title={item.title}>
        {CASE_KIND_LABELS[item.kind]} · {PLATFORM_LABELS[item.platform]}
      </PageHeader>
      <div className="flex flex-wrap items-center gap-2">
        {runs ? (
          <select className="input w-auto" value={item.status} onChange={(e) => void setStatus(e.target.value as CaseStatus)} aria-label="Status">
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {CASE_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-sm font-medium">{CASE_STATUS_LABELS[item.status]}</span>
        )}
        {item.infringing_url ? (
          <a className="btn btn-ghost" href={item.infringing_url} target="_blank" rel="noreferrer noopener nofollow">
            Open the copy
          </a>
        ) : null}
      </div>

      <section className="mt-10">
        <SectionTitle
          title="Evidence"
          count={evidence.length}
          action={
            evidence.length ? (
              <Button variant="ghost" busy={action.busy} onClick={() => void verify()}>
                Check the log
              </Button>
            ) : null
          }
        />
        {verified ? <p className="mt-1 text-sm text-ok" role="status">{verified}</p> : null}
        {evidence.length ? (
          <ol className="rows mt-2">
            {evidence.map((e) => (
              <li key={e.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2.5">
                <span className="w-28 text-sm text-muted tabular-nums">{formatWhen(e.captured_at, zone)}</span>
                <span className="min-w-0 flex-1 break-words">
                  {e.kind === 'note' ? (
                    <span className="whitespace-pre-wrap">{e.note}</span>
                  ) : e.kind === 'link' ? (
                    <a className="underline underline-offset-2" href={e.url!} target="_blank" rel="noreferrer noopener nofollow">
                      {e.url}
                    </a>
                  ) : (
                    <button type="button" className="underline underline-offset-2" onClick={() => void open(e)}>
                      {e.file_name}
                    </button>
                  )}
                </span>
                <span className="font-mono text-xs text-faint" title={e.hash}>
                  {shortHash(e.hash)}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-2 text-muted">Nothing logged yet.</p>
        )}
        {runs ? (
          <form onSubmit={addEvidence} className="mt-4 grid gap-3 rounded-xl bg-sunken p-4">
            <Field label="Note">
              <textarea className="input min-h-16" value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000} placeholder="Views, upload date, account name…" />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Link">
                <input className="input" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} maxLength={1000} placeholder="https://" />
              </Field>
              <Field label="Screenshot or file">
                <input className="input" type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </Field>
            </div>
            <ErrorNote message={action.error} />
            <div>
              <Button type="submit" variant="primary" busy={action.busy}>
                Add to the log
              </Button>
            </div>
            <p className="text-xs text-faint">Logged items can’t be edited or removed. Each one is timed and sealed with the one before.</p>
          </form>
        ) : null}
      </section>

      {me.role !== 'compliance_legal' ? (
        <section className="mt-10">
          <SectionTitle
            title="Notice"
            action={
              <Button
                variant="ghost"
                onClick={() => {
                  void navigator.clipboard?.writeText(notice).then(() => {
                    setCopied(true)
                    window.setTimeout(() => setCopied(false), 2000)
                  })
                }}
              >
                <Copy size={16} aria-hidden="true" /> {copied ? 'Copied' : 'Copy'}
              </Button>
            }
          />
          <pre className="mt-2 whitespace-pre-wrap rounded-xl bg-sunken p-4 font-sans text-sm">{notice}</pre>
          <p className="mt-2 text-xs text-faint">Paste it into {PLATFORM_LABELS[item.platform]}’s copyright report form. The statements at the end are yours to confirm.</p>
        </section>
      ) : null}
    </div>
  )
}

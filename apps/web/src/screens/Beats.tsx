// The beat shelf: beats for sale, their watermarked previews, and every
// licence sold on each. Selling one opens a studio job with the price on the
// quote and a draft licence ready to issue.
import { useMemo, useState, type FormEvent } from 'react'
import { BackLink, Button, Dot, Empty, ErrorNote, Field, PageHeader, SectionTitle } from '../components/ui'
import { beatAvailability, beatMeta, DEFAULT_TERMS, KIND_LABELS, licenceLabel, STATUS_LABELS, type Beat, type LicenceKind } from '../lib/beats'
import { useAction, useRoute } from '../lib/hooks'
import { CURRENCIES, formatMoney, moneyInput, parseMoney } from '../lib/money'
import { formatSeconds, loadTag, makePreview, type PreviewStage } from '../lib/preview'
import { canRunStudio } from '../lib/roles'
import type { StudioData } from '../lib/studio'
import { db, ok, value } from '../lib/supabase'
import { useWorkspace } from '../workspace'
import { previewUrl } from './Job'

const STAGE_TEXT: Record<PreviewStage, string> = {
  reading: 'Reading the file',
  watermarking: 'Adding your tag',
  encoding: 'Making the preview',
}

export function BeatsPage({ data, reload }: { data: StudioData; reload: () => void }) {
  const { me } = useWorkspace()
  const runs = canRunStudio(me.role)
  const [adding, setAdding] = useState(false)
  const [showOld, setShowOld] = useState(false)
  const shelf = data.beats.filter((b) => !b.archived && !b.sold_exclusive_at)
  const off = data.beats.filter((b) => b.archived || b.sold_exclusive_at)

  return (
    <div>
      <BackLink href="#/studio">Studio</BackLink>
      <PageHeader title="Beats">
        Your beats for sale. Sell a lease or an exclusive and Fyba OS opens the job, prices it, and drafts the licence
        for the buyer to sign. A beat sold exclusively can’t be licensed again.
      </PageHeader>

      {runs && !adding ? (
        <Button variant="primary" onClick={() => setAdding(true)}>
          Add a beat
        </Button>
      ) : null}
      {adding ? (
        <BeatForm
          data={data}
          onDone={(saved) => {
            setAdding(false)
            if (saved) reload()
          }}
        />
      ) : null}

      {data.beats.length === 0 && !adding ? (
        <div className="mt-6">
          <Empty title="No beats yet">
            Add a beat with its lease and exclusive prices. Upload the bounce and your browser makes a tagged preview to
            send buyers; the full file stays with you.
          </Empty>
        </div>
      ) : null}

      {shelf.length ? (
        <section className="mt-8">
          <SectionTitle title="For sale" count={shelf.length} />
          <ul className="rows">
            {shelf.map((beat) => (
              <BeatRow key={beat.id} beat={beat} data={data} runs={runs} reload={reload} />
            ))}
          </ul>
        </section>
      ) : null}

      {off.length ? (
        <section className="mt-8">
          <button type="button" className="py-2 text-[0.9375rem] font-semibold text-muted" onClick={() => setShowOld((v) => !v)}>
            Sold exclusively or off the shelf <span className="text-sm font-normal tabular-nums text-faint">{off.length}</span>
          </button>
          {showOld ? (
            <ul className="rows">
              {off.map((beat) => (
                <BeatRow key={beat.id} beat={beat} data={data} runs={runs} reload={reload} />
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
    </div>
  )
}

function BeatRow({ beat, data, runs, reload }: { beat: Beat; data: StudioData; runs: boolean; reload: () => void }) {
  const [mode, setMode] = useState<'view' | 'edit' | 'sell'>('view')
  const action = useAction()
  const licences = data.licences.filter((l) => l.beat_id === beat.id)
  const live = licences.filter((l) => l.status === 'issued' || l.status === 'signed')
  const availability = beatAvailability(beat)
  const prices = [
    beat.lease_price_cents !== null ? `Lease ${formatMoney(beat.lease_price_cents, beat.currency)}` : null,
    beat.exclusive_price_cents !== null ? `Exclusive ${formatMoney(beat.exclusive_price_cents, beat.currency)}` : null,
  ].filter(Boolean)

  async function setArchived(archived: boolean) {
    const saved = await action.run(async () => ok(await db().from('beats').update({ archived }).eq('id', beat.id)))
    if (saved) reload()
  }

  async function remove() {
    const removed = await action.run(async () => {
      ok(await db().from('beats').delete().eq('id', beat.id))
      if (beat.preview_path) await db().storage.from('previews').remove([beat.preview_path])
    })
    if (removed) reload()
  }

  if (mode === 'edit') {
    return (
      <li className="py-3">
        <BeatForm data={data} beat={beat} onDone={(saved) => (setMode('view'), saved && reload())} />
      </li>
    )
  }

  return (
    <li className="py-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="font-medium">{beat.title}</p>
        <p className="text-sm text-muted">{beatMeta(beat)}</p>
        <p className="ml-auto flex items-center gap-1.5 text-sm text-muted">
          <Dot tone={availability.open ? 'none' : 'green'} />
          {availability.text}
        </p>
      </div>
      {prices.length ? <p className="mt-0.5 text-sm tabular-nums text-muted">{prices.join(' · ')}</p> : null}
      {beat.preview_path ? (
        <audio className="mt-3 w-full" controls preload="none" src={previewUrl(beat.preview_path)}>
          <a href={previewUrl(beat.preview_path)}>Play the preview</a>
        </audio>
      ) : null}
      {licences.length ? (
        <ul className="mt-3 grid gap-1 text-sm">
          {licences.map((l) => (
            <li key={l.id}>
              <a className="underline underline-offset-2" href={`#/studio/${l.job_id}`}>
                {licenceLabel(l.number)}
              </a>{' '}
              <span className="text-muted">
                {KIND_LABELS[l.kind]} to {l.licensee_name}, {STATUS_LABELS[l.status].toLowerCase()}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {runs && mode === 'view' ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {availability.open ? (
            <Button variant="quiet" onClick={() => setMode('sell')}>
              Sell a licence
            </Button>
          ) : null}
          <Button variant="ghost" onClick={() => setMode('edit')}>
            Edit
          </Button>
          {!beat.sold_exclusive_at ? (
            <Button variant="ghost" busy={action.busy} onClick={() => void setArchived(!beat.archived)}>
              {beat.archived ? 'Put back on sale' : 'Take off sale'}
            </Button>
          ) : null}
          {licences.length === 0 ? (
            <Button variant="ghost" busy={action.busy} onClick={() => void remove()}>
              Delete
            </Button>
          ) : null}
        </div>
      ) : null}
      {mode === 'sell' ? <SellForm beat={beat} data={data} hasLive={live.length > 0} onDone={() => setMode('view')} /> : null}
      <ErrorNote message={action.error} />
    </li>
  )
}

function BeatForm({ data, beat, onDone }: { data: StudioData; beat?: Beat; onDone: (saved: boolean) => void }) {
  const { org } = useWorkspace()
  const action = useAction()
  const [title, setTitle] = useState(beat?.title ?? '')
  const [genre, setGenre] = useState(beat?.genre ?? '')
  const [bpm, setBpm] = useState(beat?.bpm ? String(beat.bpm) : '')
  const [key, setKey] = useState(beat?.musical_key ?? '')
  const [currency, setCurrency] = useState(beat?.currency ?? data.settings?.default_currency ?? 'USD')
  const leaseRate = data.rates.find((r) => r.service === 'beat_lease' && r.currency === currency)
  const exclusiveRate = data.rates.find((r) => r.service === 'beat_exclusive' && r.currency === currency)
  const [lease, setLease] = useState(moneyInput(beat ? beat.lease_price_cents : leaseRate?.price_cents))
  const [exclusive, setExclusive] = useState(moneyInput(beat ? beat.exclusive_price_cents : exclusiveRate?.price_cents))
  const [notes, setNotes] = useState(beat?.notes ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [progress, setProgress] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!title.trim()) return action.setError('Give the beat a name.')
    const bpmNumber = bpm.trim() ? Number(bpm) : null
    if (bpmNumber !== null && (!Number.isInteger(bpmNumber) || bpmNumber < 40 || bpmNumber > 300))
      return action.setError('BPM is a whole number from 40 to 300.')
    const leaseCents = lease.trim() ? parseMoney(lease) : null
    const exclusiveCents = exclusive.trim() ? parseMoney(exclusive) : null
    if ((lease.trim() && leaseCents === null) || (exclusive.trim() && exclusiveCents === null))
      return action.setError('Prices are amounts like 50 or 1,500.')
    let uploaded: string | null = null
    const saved = await action.run(async () => {
      const client = db()
      const fields = {
        title: title.trim(),
        genre: genre.trim() || null,
        bpm: bpmNumber,
        musical_key: key.trim() || null,
        currency,
        lease_price_cents: leaseCents,
        exclusive_price_cents: exclusiveCents,
        notes: notes.trim() || null,
      }
      let row: Pick<Beat, 'id' | 'preview_key' | 'preview_path'>
      if (beat) {
        ok(await client.from('beats').update(fields).eq('id', beat.id))
        row = beat
      } else {
        row = value<Pick<Beat, 'id' | 'preview_key' | 'preview_path'>>(
          await client.from('beats').insert({ ...fields, org_id: org.id }).select('id, preview_key, preview_path').single(),
        )
      }
      if (file) {
        const tagPath = data.settings?.tag_path
        setProgress(tagPath ? 'Loading your producer tag…' : 'Reading the file…')
        const tag = tagPath ? await loadTag(previewUrl(tagPath)) : null
        const preview = await makePreview(
          file,
          (stage, fraction) => setProgress(`${STAGE_TEXT[stage]}${stage === 'encoding' ? ` ${Math.round(fraction * 100)}%` : ''}…`),
          tag,
        )
        setProgress('Uploading the preview…')
        const path = `${row.preview_key}/${crypto.randomUUID()}.mp3`
        const upload = await client.storage.from('previews').upload(path, preview.blob, {
          contentType: 'audio/mpeg',
          cacheControl: '31536000',
          upsert: false,
        })
        if (upload.error) throw upload.error
        uploaded = path
        ok(await client.from('beats').update({ preview_path: path, preview_seconds: preview.seconds }).eq('id', row.id))
        if (row.preview_path) await client.storage.from('previews').remove([row.preview_path])
      }
    })
    setProgress(null)
    if (!saved && uploaded) await db().storage.from('previews').remove([uploaded])
    if (saved) onDone(true)
  }

  return (
    <form onSubmit={submit} className="mt-4 grid gap-4 rounded-xl border border-line p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Beat name">
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} autoFocus />
        </Field>
        <Field label="Genre">
          <input className="input" value={genre} onChange={(e) => setGenre(e.target.value)} maxLength={60} placeholder="Dancehall" />
        </Field>
      </div>
      <div className="grid grid-cols-3 gap-4">
        <Field label="BPM">
          <input className="input" inputMode="numeric" value={bpm} onChange={(e) => setBpm(e.target.value)} />
        </Field>
        <Field label="Key">
          <input className="input" value={key} onChange={(e) => setKey(e.target.value)} maxLength={12} placeholder="F#m" />
        </Field>
        <Field label="Currency">
          <select className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {[...new Set([currency, ...CURRENCIES])].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Lease price">
          <input className="input" inputMode="decimal" value={lease} onChange={(e) => setLease(e.target.value)} />
        </Field>
        <Field label="Exclusive price">
          <input className="input" inputMode="decimal" value={exclusive} onChange={(e) => setExclusive(e.target.value)} />
        </Field>
      </div>
      <Field
        label={beat?.preview_path ? 'Replace the preview' : 'Audio for the preview'}
        hint={
          data.settings?.tag_path
            ? 'Your producer tag goes over it every 25 seconds. The original never leaves your computer.'
            : 'A soft bell goes over it every 25 seconds. Add your own producer tag on the rate card page.'
        }
      >
        <input className="input" type="file" accept="audio/*,.wav,.aif,.aiff,.flac,.mp3,.m4a" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </Field>
      <Field label="Notes" hint="Only you see these.">
        <textarea className="input min-h-16" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
      </Field>
      {beat?.preview_seconds ? <p className="text-sm text-muted">Current preview: {formatSeconds(beat.preview_seconds)} long.</p> : null}
      {progress ? (
        <p className="text-sm text-muted" role="status">
          {progress}
        </p>
      ) : null}
      <ErrorNote message={action.error} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" busy={action.busy}>
          {beat ? 'Save beat' : 'Add beat'}
        </Button>
        <Button variant="ghost" onClick={() => onDone(false)} disabled={action.busy}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

/** Opens a job for the sale, prices it, and drafts the licence. */
function SellForm({ beat, data, hasLive, onDone }: { beat: Beat; data: StudioData; hasLive: boolean; onDone: () => void }) {
  const { org } = useWorkspace()
  const { go } = useRoute()
  const action = useAction()
  const [kind, setKind] = useState<LicenceKind>('lease')
  const [clientName, setClientName] = useState('')
  const [artistName, setArtistName] = useState('')
  const existing = useMemo(
    () => data.clients.find((c) => c.name.trim().toLowerCase() === clientName.trim().toLowerCase()),
    [data.clients, clientName],
  )
  const price = kind === 'lease' ? beat.lease_price_cents : beat.exclusive_price_cents
  const rate = data.rates.find((r) => r.service === (kind === 'lease' ? 'beat_lease' : 'beat_exclusive') && r.currency === beat.currency)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!clientName.trim()) return action.setError('Who’s buying? Add their name.')
    let jobId = ''
    const saved = await action.run(async () => {
      const client = db()
      const clientId =
        existing?.id ??
        value<{ id: string }>(await client.from('clients').insert({ org_id: org.id, name: clientName.trim() }).select('id').single()).id
      jobId = value<{ id: string }>(
        await client
          .from('jobs')
          .insert({
            org_id: org.id,
            client_id: clientId,
            title: `${KIND_LABELS[kind]}: ${beat.title}`,
            source: 'other',
            currency: beat.currency,
            // Beats are paid up front, in full.
            deposit_percent: 100,
            revisions_included: 0,
          })
          .select('id')
          .single(),
      ).id
      const cents = price ?? rate?.price_cents ?? 0
      if (cents > 0) {
        ok(
          await client.from('job_lines').insert({
            org_id: org.id,
            job_id: jobId,
            position: 1,
            service: kind === 'lease' ? 'beat_lease' : 'beat_exclusive',
            description: `${KIND_LABELS[kind]} licence: ${beat.title}`,
            quantity: 1,
            unit: 'beat',
            unit_price_cents: cents,
            floor_cents: rate?.floor_cents ?? null,
            rate_id: rate?.id ?? null,
          }),
        )
      }
      ok(
        await client.from('beat_licences').insert({
          org_id: org.id,
          beat_id: beat.id,
          job_id: jobId,
          kind,
          licensee_name: clientName.trim(),
          artist_name: artistName.trim() || null,
          currency: beat.currency,
          price_cents: cents,
          credit_line: data.settings?.business_name ? `Prod. by ${data.settings.business_name}` : null,
          ...DEFAULT_TERMS[kind],
        }),
      )
    })
    if (saved) {
      onDone()
      go(`/studio/${jobId}`)
    }
  }

  return (
    <form onSubmit={submit} className="mt-3 grid gap-4 rounded-xl bg-sunken p-4">
      <fieldset className="flex flex-wrap gap-2">
        <legend className="field-label mb-2">What they’re buying</legend>
        {(['lease', 'exclusive'] as const).map((k) => (
          <label key={k} className={`btn ${kind === k ? 'btn-primary' : 'btn-quiet'}`}>
            <input type="radio" className="sr-only" name={`kind-${beat.id}`} checked={kind === k} onChange={() => setKind(k)} />
            {KIND_LABELS[k]}
            {(k === 'lease' ? beat.lease_price_cents : beat.exclusive_price_cents) !== null
              ? ` · ${formatMoney((k === 'lease' ? beat.lease_price_cents : beat.exclusive_price_cents) ?? 0, beat.currency)}`
              : ''}
          </label>
        ))}
      </fieldset>
      {kind === 'exclusive' && hasLive ? (
        <p className="text-sm text-warn">
          This beat already has leases out. They stay valid after the exclusive, and the licence says so. Tell the buyer.
        </p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Buyer’s legal name" hint={existing ? 'An existing client.' : 'A new client is added.'}>
          <input className="input" value={clientName} onChange={(e) => setClientName(e.target.value)} list={`clients-${beat.id}`} maxLength={160} />
          <datalist id={`clients-${beat.id}`}>
            {data.clients.map((c) => (
              <option key={c.id} value={c.name} />
            ))}
          </datalist>
        </Field>
        <Field label="Artist name, if different">
          <input className="input" value={artistName} onChange={(e) => setArtistName(e.target.value)} maxLength={120} />
        </Field>
      </div>
      <p className="text-sm text-muted">
        This opens a job with the price on the quote and a draft licence. Check the terms there, then issue it.
      </p>
      <ErrorNote message={action.error} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" busy={action.busy}>
          Open the sale
        </Button>
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

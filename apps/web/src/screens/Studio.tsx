import { useMemo, useState, type FormEvent } from 'react'
import { BackLink, Button, Dot, Empty, ErrorNote, Field, Loading, Note, PageHeader, SectionTitle } from '../components/ui'
import { useAction, useNow, useRoute } from '../lib/hooks'
import { CURRENCIES, formatMoney, formatTotals, moneyInput, parseMoney, sumByCurrency } from '../lib/money'
import {
  bundleJobs,
  isOpenJob,
  nextStep,
  SERVICE_LABELS,
  SOURCE_LABELS,
  UNIT_LABELS,
  type Job,
  type JobBundle,
  type JobSource,
  type Rate,
  type RateUnit,
  type StudioData,
  type StudioService,
  type StudioSettings,
} from '../lib/studio'
import { isPayLink } from '../lib/royalties'
import { canRunStudio, canSeeStudio } from '../lib/roles'
import { useStudioData } from '../lib/studioData'
import { db, ok, value } from '../lib/supabase'
import { deviceTimeZone } from '../lib/time'
import { useWorkspace } from '../workspace'
import { BeatsPage } from './Beats'
import { JobPage, previewUrl } from './Job'
import { makeTagFile, MAX_TAG_SECONDS } from '../lib/preview'

export function StudioScreen({ params }: { params: string[] }) {
  const { me } = useWorkspace()
  const studio = useStudioData()
  if (!canSeeStudio(me.role)) {
    return (
      <Empty title="The studio desk is for label admins">
        Quotes, clients and money live here. Ask a label admin if you need something from it.
      </Empty>
    )
  }
  if (!studio.data) {
    return studio.error ? <ErrorNote message={studio.error} /> : <Loading label="Loading the studio desk" />
  }
  const page = params[0]
  if (page === 'rates') return <RatesPage data={studio.data} reload={studio.reload} />
  if (page === 'beats') return <BeatsPage data={studio.data} reload={studio.reload} />
  if (page === 'new') return <NewJob data={studio.data} reload={studio.reload} />
  if (page) return <JobPage jobId={page} studio={studio} />
  return <JobBoard data={studio.data} />
}

// -----------------------------------------------------------------------------
// The board: every job by where it stands
// -----------------------------------------------------------------------------
const GROUPS: { title: string; stages: Job['stage'][] }[] = [
  { title: 'Inquiries', stages: ['inquiry'] },
  { title: 'Quotes out', stages: ['quoted'] },
  { title: 'Booked and in progress', stages: ['booked', 'in_progress'] },
  { title: 'Delivered', stages: ['delivered'] },
]

function JobBoard({ data }: { data: StudioData }) {
  const { me } = useWorkspace()
  const now = useNow()
  const timeZone = useMemo(deviceTimeZone, [])
  const bundles = useMemo(() => bundleJobs(data), [data])
  const open = bundles.filter((b) => isOpenJob(b.job))
  const closed = bundles
    .filter((b) => !isOpenJob(b.job))
    .sort((a, b) => (b.job.closed_at ?? b.job.updated_at).localeCompare(a.job.closed_at ?? a.job.updated_at))
  const owed = sumByCurrency(
    bundles
      .filter((b) => b.job.stage !== 'inquiry' && b.job.stage !== 'quoted' && b.job.stage !== 'lost' && b.money.balance > 0)
      .map((b) => ({ currency: b.job.currency, cents: b.money.balance })),
  )
  const owedText = [...owed.values()].some((c) => c > 0) ? ` ${formatTotals(owed)} still to collect.` : ''
  const claimText = data.claims.length
    ? ` ${data.claims.length} payment${data.claims.length === 1 ? '' : 's'} from clients to confirm.`
    : ''
  const runs = canRunStudio(me.role)

  return (
    <div>
      <PageHeader title="Studio">
        {bundles.length
          ? `${open.length} open job${open.length === 1 ? '' : 's'}.${owedText}${claimText}`
          : 'Inquiries, quotes, sessions, deliveries and money for your own work as a producer, writer and engineer.'}
      </PageHeader>

      {runs ? (
        <div className="flex flex-wrap gap-2">
          <a className="btn btn-primary" href="#/studio/new">
            Log an inquiry
          </a>
          <a className="btn btn-quiet" href="#/studio/beats">
            Beats
          </a>
          <a className="btn btn-quiet" href="#/studio/rates">
            Rate card and terms
          </a>
        </div>
      ) : null}

      {runs && data.rates.length === 0 ? (
        <div className="mt-6">
          <Empty title="Set your rate card first">
            Quotes price themselves from it, line by line, and you get a warning before you go under your floor.{' '}
            <a className="font-medium text-ink underline underline-offset-2" href="#/studio/rates">
              Write your rate card
            </a>
          </Empty>
        </div>
      ) : null}

      {bundles.length === 0 ? (
        <div className="mt-6">
          <Empty title="No jobs yet">
            When someone asks for a beat, a mix or a session (by DM, WhatsApp or email), log it here. You’ll price it,
            send the quote and follow it through to paid.
          </Empty>
        </div>
      ) : null}

      {GROUPS.map(({ title, stages }) => {
        const list = open.filter((b) => stages.includes(b.job.stage))
        if (!list.length) return null
        return (
          <section key={title} className="mt-8">
            <SectionTitle title={title} count={list.length} />
            <ul className="rows">
              {list.map((bundle) => (
                <JobRow key={bundle.job.id} bundle={bundle} now={now} timeZone={timeZone} />
              ))}
            </ul>
          </section>
        )
      })}

      {closed.length > 0 ? (
        <details className="mt-8">
          <summary className="cursor-pointer py-2 text-[0.9375rem] font-semibold text-muted">
            Closed <span className="text-sm font-normal tabular-nums text-faint">{closed.length}</span>
          </summary>
          <ul className="rows">
            {closed.slice(0, 50).map((bundle) => (
              <JobRow key={bundle.job.id} bundle={bundle} now={now} timeZone={timeZone} />
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  )
}

function JobRow({ bundle, now, timeZone }: { bundle: JobBundle; now: Date; timeZone: string }) {
  const { job, client, money } = bundle
  const step = nextStep(bundle, now, timeZone)
  return (
    <li>
      <a href={`#/studio/${job.id}`} className="-mx-2 flex items-start gap-4 rounded-lg px-2 py-3 hover:bg-hover">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{client?.name ?? 'Client'}</p>
          <p className="truncate text-sm text-muted">{job.title}</p>
        </div>
        <div className="max-w-[55%] shrink-0 text-right">
          <p className="text-sm font-medium tabular-nums">{money.total ? formatMoney(money.total, job.currency) : 'Not priced'}</p>
          <p className="flex items-center justify-end gap-1.5 text-sm text-muted">
            <Dot tone={step.tone} />
            <span className="truncate">{step.text}</span>
          </p>
        </div>
      </a>
    </li>
  )
}

// -----------------------------------------------------------------------------
// Logging an inquiry
// -----------------------------------------------------------------------------
const SOURCES: JobSource[] = ['whatsapp', 'instagram', 'email', 'phone', 'referral', 'in_person', 'website', 'other']

function NewJob({ data, reload }: { data: StudioData; reload: () => void }) {
  const { org, artists } = useWorkspace()
  const { go } = useRoute()
  const action = useAction()
  const defaultCurrency = data.settings?.default_currency ?? org.base_currency ?? 'USD'
  const [clientName, setClientName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [instagram, setInstagram] = useState('')
  const [title, setTitle] = useState('')
  const [source, setSource] = useState<JobSource>('whatsapp')
  const [request, setRequest] = useState('')
  const [dueOn, setDueOn] = useState('')
  const [currency, setCurrency] = useState(defaultCurrency)
  const [artistId, setArtistId] = useState('')
  const [picked, setPicked] = useState<string[]>([])

  const existing = data.clients.find((c) => c.name.trim().toLowerCase() === clientName.trim().toLowerCase())
  const rates = data.rates.filter((r) => r.active && r.currency === currency)
  const currencies = [...new Set([defaultCurrency, ...data.rates.map((r) => r.currency), ...CURRENCIES])]

  function toggle(rateId: string) {
    setPicked((list) => (list.includes(rateId) ? list.filter((id) => id !== rateId) : [...list, rateId]))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!clientName.trim()) return action.setError('Who’s asking? Add the client’s name.')
    if (!title.trim()) return action.setError('Say what they want, like “Mix and master for Bad Fi Real”.')
    let jobId = ''
    const saved = await action.run(async () => {
      const client = db()
      let clientId = existing?.id
      if (!clientId) {
        clientId = value<{ id: string }>(
          await client
            .from('clients')
            .insert({
              org_id: org.id,
              name: clientName.trim(),
              phone: phone.trim() || null,
              email: email.trim() || null,
              instagram: instagram.trim() || null,
            })
            .select('id')
            .single(),
        ).id
      }
      jobId = value<{ id: string }>(
        await client
          .from('jobs')
          .insert({
            org_id: org.id,
            client_id: clientId,
            artist_id: artistId || null,
            title: title.trim(),
            source,
            request: request.trim() || null,
            due_on: dueOn || null,
            currency,
            deposit_percent: data.settings?.deposit_percent ?? 50,
            revisions_included: data.settings?.revisions_included ?? 2,
          })
          .select('id')
          .single(),
      ).id
      const chosen = data.rates.filter((r) => picked.includes(r.id) && r.currency === currency)
      if (chosen.length) {
        ok(
          await client.from('job_lines').insert(
            chosen.map((rate, index) => ({
              org_id: org.id,
              job_id: jobId,
              position: index + 1,
              service: rate.service,
              description: rate.name,
              quantity: 1,
              unit: rate.unit,
              unit_price_cents: rate.price_cents,
              floor_cents: rate.floor_cents,
              rate_id: rate.id,
            })),
          ),
        )
      }
    })
    if (saved && jobId) {
      reload()
      go(`/studio/${jobId}`)
    }
  }

  return (
    <div>
      <BackLink href="#/studio">Studio</BackLink>
      <PageHeader title="Log an inquiry">Get it down while it’s fresh. You can price and send the quote next.</PageHeader>

      <form onSubmit={submit} className="grid gap-5">
        <Field label="Who’s asking" hint={existing ? 'Already a client. This job goes on their history.' : undefined}>
          <input
            className="input"
            value={clientName}
            onChange={(e) => setClientName(e.target.value)}
            list="studio-clients"
            autoComplete="off"
            placeholder="Artist or client name"
            required
          />
          <datalist id="studio-clients">
            {data.clients.map((c) => (
              <option key={c.id} value={c.name} />
            ))}
          </datalist>
        </Field>

        {!existing && clientName.trim() ? (
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="WhatsApp or phone">
              <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="+1 876 …" />
            </Field>
            <Field label="Email">
              <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Instagram">
              <input className="input" value={instagram} onChange={(e) => setInstagram(e.target.value)} placeholder="@handle" />
            </Field>
          </div>
        ) : null}

        <Field label="What they want">
          <input
            className="input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Mix and master for “Bad Fi Real”"
            maxLength={200}
            required
          />
        </Field>

        <fieldset className="grid gap-2">
          <legend className="field-label mb-2">Where it came from</legend>
          <div className="flex flex-wrap gap-2">
            {SOURCES.map((s) => (
              <button key={s} type="button" className="chip" aria-pressed={source === s} onClick={() => setSource(s)}>
                {SOURCE_LABELS[s]}
              </button>
            ))}
          </div>
        </fieldset>

        <Field label="Their message" hint="Paste the DM or email so the details are all here.">
          <textarea className="input min-h-28" value={request} onChange={(e) => setRequest(e.target.value)} maxLength={4000} />
        </Field>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Needed by">
            <input className="input" type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
          </Field>
          <Field label="Currency">
            <select
              className="input"
              value={currency}
              onChange={(e) => {
                setCurrency(e.target.value)
                setPicked([])
              }}
            >
              {currencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
          {artists.length ? (
            <Field label="For one of your artists">
              <select className="input" value={artistId} onChange={(e) => setArtistId(e.target.value)}>
                <option value="">No, an outside client</option>
                {artists.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
        </div>

        {rates.length ? (
          <fieldset className="grid gap-2">
            <legend className="field-label mb-2">Price it now (optional)</legend>
            <div className="flex flex-wrap gap-2">
              {rates.map((rate) => (
                <button key={rate.id} type="button" className="chip" aria-pressed={picked.includes(rate.id)} onClick={() => toggle(rate.id)}>
                  {rate.name} {formatMoney(rate.price_cents, rate.currency)}
                </button>
              ))}
            </div>
          </fieldset>
        ) : null}

        <ErrorNote message={action.error} />
        <div className="flex gap-2">
          <Button type="submit" variant="primary" busy={action.busy}>
            Log inquiry
          </Button>
          <a className="btn btn-ghost" href="#/studio">
            Cancel
          </a>
        </div>
      </form>
    </div>
  )
}

// -----------------------------------------------------------------------------
// Rate card and terms
// -----------------------------------------------------------------------------
const SERVICES: StudioService[] = [
  'production',
  'beat_lease',
  'beat_exclusive',
  'writing',
  'recording',
  'mixing',
  'mastering',
  'feature',
  'other',
]
const UNITS: RateUnit[] = ['song', 'hour', 'session', 'verse', 'beat', 'job']
const DEFAULT_UNIT: Record<StudioService, RateUnit> = {
  production: 'song',
  beat_lease: 'beat',
  beat_exclusive: 'beat',
  writing: 'song',
  recording: 'hour',
  mixing: 'song',
  mastering: 'song',
  feature: 'verse',
  other: 'job',
}

function RatesPage({ data, reload }: { data: StudioData; reload: () => void }) {
  const { me } = useWorkspace()
  const runs = canRunStudio(me.role)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const byCurrency = useMemo(() => {
    const map = new Map<string, Rate[]>()
    for (const rate of data.rates) map.set(rate.currency, [...(map.get(rate.currency) ?? []), rate])
    return map
  }, [data.rates])

  return (
    <div>
      <BackLink href="#/studio">Studio</BackLink>
      <PageHeader title="Rate card and terms">
        Your prices role by role, with the floor you won’t go under. Quotes are built from these lines.
      </PageHeader>

      {runs && !adding ? (
        <Button variant="primary" onClick={() => setAdding(true)}>
          Add a rate
        </Button>
      ) : null}
      {adding ? (
        <RateForm
          defaultCurrency={data.settings?.default_currency ?? 'USD'}
          position={data.rates.length + 1}
          onDone={(saved) => {
            setAdding(false)
            if (saved) reload()
          }}
        />
      ) : null}

      {data.rates.length === 0 && !adding ? (
        <div className="mt-6">
          <Empty title="No rates yet">
            Add what you charge for production, beats, writing, recording by the hour, mixing, mastering and features. Add
            the same service in JMD and USD if you quote in both.
          </Empty>
        </div>
      ) : null}

      {[...byCurrency.entries()].map(([currency, list]) => (
        <section key={currency} className="mt-8">
          <SectionTitle title={`In ${currency}`} count={list.length} />
          <ul className="rows">
            {list.map((rate) =>
              editing === rate.id ? (
                <li key={rate.id} className="py-3">
                  <RateForm
                    rate={rate}
                    defaultCurrency={rate.currency}
                    position={rate.position}
                    onDone={(saved) => {
                      setEditing(null)
                      if (saved) reload()
                    }}
                  />
                </li>
              ) : (
                <li key={rate.id} className="flex items-center gap-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className={`font-medium ${rate.active ? '' : 'text-faint line-through'}`}>{rate.name}</p>
                    <p className="text-sm text-muted">
                      {SERVICE_LABELS[rate.service]}, per {UNIT_LABELS[rate.unit].one}
                      {rate.floor_cents !== null ? `. Floor ${formatMoney(rate.floor_cents, rate.currency)}` : '. No floor set'}
                    </p>
                  </div>
                  <p className="font-medium tabular-nums">{formatMoney(rate.price_cents, rate.currency)}</p>
                  {runs ? (
                    <Button variant="ghost" onClick={() => setEditing(rate.id)}>
                      Edit
                    </Button>
                  ) : null}
                </li>
              ),
            )}
          </ul>
        </section>
      ))}

      <StudioSettingsForm settings={data.settings} onSaved={reload} readOnly={!runs} />
      <ProducerTag settings={data.settings} onSaved={reload} readOnly={!runs} />
      <OnlinePayments settings={data.settings} onSaved={reload} readOnly={!runs} />
    </div>
  )
}

function RateForm({
  rate,
  defaultCurrency,
  position,
  onDone,
}: {
  rate?: Rate
  defaultCurrency: string
  position: number
  onDone: (saved: boolean) => void
}) {
  const { org } = useWorkspace()
  const action = useAction()
  const [service, setService] = useState<StudioService>(rate?.service ?? 'mixing')
  const [name, setName] = useState(rate?.name ?? '')
  const [unit, setUnit] = useState<RateUnit>(rate?.unit ?? 'song')
  const [currency, setCurrency] = useState(rate?.currency ?? defaultCurrency)
  const [price, setPrice] = useState(moneyInput(rate?.price_cents))
  const [floor, setFloor] = useState(moneyInput(rate?.floor_cents))
  const [active, setActive] = useState(rate?.active ?? true)
  const [confirmDelete, setConfirmDelete] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const priceCents = parseMoney(price)
    const floorCents = floor.trim() ? parseMoney(floor) : null
    if (priceCents === null) return action.setError('Enter the price as a number, like 150 or 25000.')
    if (floor.trim() && floorCents === null) return action.setError('Enter the floor as a number, or leave it empty.')
    if (floorCents !== null && floorCents > priceCents) return action.setError('Your floor can’t be above your price.')
    const fields = {
      service,
      name: name.trim() || SERVICE_LABELS[service],
      unit,
      currency,
      price_cents: priceCents,
      floor_cents: floorCents,
      active,
    }
    const saved = await action.run(async () => {
      if (rate) ok(await db().from('rates').update(fields).eq('id', rate.id))
      else ok(await db().from('rates').insert({ ...fields, org_id: org.id, position }))
    })
    if (saved) onDone(true)
  }

  async function remove() {
    if (!rate) return
    const removed = await action.run(async () => ok(await db().from('rates').delete().eq('id', rate.id)))
    if (removed) onDone(true)
  }

  return (
    <form onSubmit={submit} className="mt-4 grid gap-4 rounded-xl border border-line p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Service">
          <select
            className="input"
            value={service}
            onChange={(e) => {
              const next = e.target.value as StudioService
              setService(next)
              if (!rate) setUnit(DEFAULT_UNIT[next])
            }}
          >
            {SERVICES.map((s) => (
              <option key={s} value={s}>
                {SERVICE_LABELS[s]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Name on the quote">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={SERVICE_LABELS[service]} maxLength={80} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Field label="Price">
          <input className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} required />
        </Field>
        <Field label="Floor" hint="The least you’ll take">
          <input className="input" inputMode="decimal" value={floor} onChange={(e) => setFloor(e.target.value)} />
        </Field>
        <Field label="Per">
          <select className="input" value={unit} onChange={(e) => setUnit(e.target.value as RateUnit)}>
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {UNIT_LABELS[u].one}
              </option>
            ))}
          </select>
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
      {rate ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="check" checked={active} onChange={(e) => setActive(e.target.checked)} />
          Offer this on new quotes
        </label>
      ) : null}
      <ErrorNote message={action.error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" busy={action.busy}>
          {rate ? 'Save rate' : 'Add rate'}
        </Button>
        <Button variant="ghost" onClick={() => onDone(false)}>
          Cancel
        </Button>
        {rate ? (
          confirmDelete ? (
            <Button variant="danger" className="ml-auto" busy={action.busy} onClick={remove}>
              Delete for good
            </Button>
          ) : (
            <Button variant="ghost" className="ml-auto" onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
          )
        ) : null}
      </div>
    </form>
  )
}

/** Your own voice tag, laid over previews in place of the bell. */
function ProducerTag({ settings, onSaved, readOnly }: { settings: StudioSettings | null; onSaved: () => void; readOnly: boolean }) {
  const { org } = useWorkspace()
  const action = useAction()
  const [file, setFile] = useState<File | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!file) return action.setError('Pick the audio file of your tag.')
    let uploaded: string | null = null
    const saved = await action.run(async () => {
      const client = db()
      setStatus('Trimming and encoding…')
      const tag = await makeTagFile(file)
      let key = settings?.tag_key
      if (!key) {
        key = value<{ tag_key: string }>(await client.from('studio_settings').insert({ org_id: org.id }).select('tag_key').single()).tag_key
      }
      setStatus('Uploading…')
      const path = `${key}/${crypto.randomUUID()}.mp3`
      const upload = await client.storage.from('previews').upload(path, tag.blob, { contentType: 'audio/mpeg', cacheControl: '31536000', upsert: false })
      if (upload.error) throw upload.error
      uploaded = path
      ok(await client.from('studio_settings').update({ tag_path: path }).eq('org_id', org.id))
      if (settings?.tag_path) await client.storage.from('previews').remove([settings.tag_path])
    })
    setStatus(null)
    if (!saved && uploaded) await db().storage.from('previews').remove([uploaded])
    if (saved) {
      setFile(null)
      onSaved()
    }
  }

  async function remove() {
    const removed = await action.run(async () => {
      ok(await db().from('studio_settings').update({ tag_path: null }).eq('org_id', org.id))
      if (settings?.tag_path) await db().storage.from('previews').remove([settings.tag_path])
    })
    if (removed) onSaved()
  }

  return (
    <section className="mt-12">
      <SectionTitle title="Your producer tag" />
      <p className="mt-1 max-w-[62ch] text-muted">
        Previews of your beats and deliveries carry a soft bell every 25 seconds. Upload your own voice tag and it goes
        there instead. Keep it short: anything past {MAX_TAG_SECONDS} seconds is cut, and silence at the ends is trimmed.
      </p>
      {settings?.tag_path ? (
        <audio className="mt-3 w-full" controls preload="none" src={previewUrl(settings.tag_path)}>
          <a href={previewUrl(settings.tag_path)}>Play your tag</a>
        </audio>
      ) : null}
      {readOnly ? null : (
        <form onSubmit={save} className="mt-3 grid gap-3">
          <Field label={settings?.tag_path ? 'Replace your tag' : 'Your tag'} hint="WAV, MP3 or M4A, a few seconds long.">
            <input className="input" type="file" accept="audio/*,.wav,.mp3,.m4a" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
          {status ? <p className="text-sm text-muted" role="status">{status}</p> : null}
          <ErrorNote message={action.error} />
          <div className="flex gap-2">
            <Button type="submit" variant="primary" busy={action.busy}>
              Save tag
            </Button>
            {settings?.tag_path ? (
              <Button variant="ghost" busy={action.busy} onClick={() => void remove()}>
                Go back to the bell
              </Button>
            ) : null}
          </div>
        </form>
      )}
    </section>
  )
}

function StudioSettingsForm({ settings, onSaved, readOnly }: { settings: StudioSettings | null; onSaved: () => void; readOnly: boolean }) {
  const { org } = useWorkspace()
  const action = useAction()
  const [done, setDone] = useState(false)
  const [businessName, setBusinessName] = useState(settings?.business_name ?? '')
  const [currency, setCurrency] = useState(settings?.default_currency ?? org.base_currency ?? 'USD')
  const [deposit, setDeposit] = useState(String(settings?.deposit_percent ?? 50))
  const [revisions, setRevisions] = useState(String(settings?.revisions_included ?? 2))
  const [validDays, setValidDays] = useState(String(settings?.quote_valid_days ?? 14))
  const [instructions, setInstructions] = useState(settings?.payment_instructions ?? '')
  const [terms, setTerms] = useState(settings?.terms ?? '')
  const [prefix, setPrefix] = useState(settings?.invoice_prefix ?? 'INV-')
  const [start, setStart] = useState(String(settings?.invoice_start ?? 1))

  async function submit(event: FormEvent) {
    event.preventDefault()
    setDone(false)
    const numbers = { deposit: Number(deposit), revisions: Number(revisions), validDays: Number(validDays), start: Number(start) }
    if (!Number.isInteger(numbers.deposit) || numbers.deposit < 0 || numbers.deposit > 100)
      return action.setError('The deposit is a percentage from 0 to 100.')
    if (!Number.isInteger(numbers.revisions) || numbers.revisions < 0 || numbers.revisions > 20)
      return action.setError('Revision rounds go from 0 to 20.')
    if (!Number.isInteger(numbers.validDays) || numbers.validDays < 1 || numbers.validDays > 365)
      return action.setError('Quotes can stay valid from 1 to 365 days.')
    if (!/^[A-Za-z0-9-]{0,12}$/.test(prefix)) return action.setError('The invoice prefix can use letters, numbers and dashes (up to 12).')
    if (!Number.isInteger(numbers.start) || numbers.start < 1) return action.setError('Invoice numbers start at 1 or more.')
    const fields = {
      business_name: businessName.trim() || null,
      default_currency: currency,
      deposit_percent: numbers.deposit,
      revisions_included: numbers.revisions,
      quote_valid_days: numbers.validDays,
      payment_instructions: instructions.trim() || null,
      terms: terms.trim() || null,
      invoice_prefix: prefix,
      invoice_start: numbers.start,
    }
    const saved = await action.run(async () => {
      // Update when the row exists; an upsert would also try to rewrite org_id.
      if (settings) ok(await db().from('studio_settings').update(fields).eq('org_id', org.id))
      else ok(await db().from('studio_settings').insert({ ...fields, org_id: org.id }))
    })
    if (saved) {
      setDone(true)
      onSaved()
    }
  }

  return (
    <section className="mt-12">
      <SectionTitle title="How quotes and invoices go out" />
      <form onSubmit={submit} className="mt-3 grid gap-5">
        <fieldset disabled={readOnly} className="grid gap-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Business name on quotes" hint={`Leave empty to use “${org.name}”.`}>
              <input className="input" value={businessName} onChange={(e) => setBusinessName(e.target.value)} maxLength={120} />
            </Field>
            <Field label="Usual currency">
              <select className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {[...new Set([currency, ...CURRENCIES])].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Field label="Deposit to book (%)">
              <input className="input" inputMode="numeric" value={deposit} onChange={(e) => setDeposit(e.target.value)} />
            </Field>
            <Field label="Revision rounds included">
              <input className="input" inputMode="numeric" value={revisions} onChange={(e) => setRevisions(e.target.value)} />
            </Field>
            <Field label="Quotes valid for (days)">
              <input className="input" inputMode="numeric" value={validDays} onChange={(e) => setValidDays(e.target.value)} />
            </Field>
          </div>
          <Field label="How to pay you" hint="Shown on every quote and invoice: bank details, PayPal, Lynk, Wise …">
            <textarea className="input min-h-24" value={instructions} onChange={(e) => setInstructions(e.target.value)} maxLength={2000} />
          </Field>
          <Field label="Terms" hint="Deposits, extra revision rounds, cancellations, who owns what until it’s paid.">
            <textarea className="input min-h-28" value={terms} onChange={(e) => setTerms(e.target.value)} maxLength={4000} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Invoice prefix">
              <input className="input" value={prefix} onChange={(e) => setPrefix(e.target.value)} maxLength={12} />
            </Field>
            <Field label="First invoice number" hint="Carry on from your old invoices.">
              <input className="input" inputMode="numeric" value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
          </div>
        </fieldset>
        <ErrorNote message={action.error} />
        {done ? <Note>Saved. New quotes and invoices use these.</Note> : null}
        {readOnly ? null : (
          <div>
            <Button type="submit" variant="primary" busy={action.busy}>
              Save
            </Button>
          </div>
        )}
      </form>
    </section>
  )
}

/** How clients can pay from their link: a PayPal.me name and/or any https pay link (WiPay, a bank's page …). */
function OnlinePayments({ settings, onSaved, readOnly }: { settings: StudioSettings | null; onSaved: () => void; readOnly: boolean }) {
  const { org } = useWorkspace()
  const action = useAction()
  const [done, setDone] = useState(false)
  const [paypal, setPaypal] = useState(settings?.paypal_me ?? '')
  const [link, setLink] = useState(settings?.pay_link ?? '')
  const [label, setLabel] = useState(settings?.pay_link_label ?? '')

  async function submit(event: FormEvent) {
    event.preventDefault()
    setDone(false)
    const handle = paypal.trim().replace(/^(https?:\/\/)?(www\.)?paypal\.me\//i, '').replace(/\/.*$/, '')
    if (handle && !/^[A-Za-z0-9]{1,20}$/.test(handle)) return action.setError('A PayPal.me name is letters and numbers only, up to 20.')
    if (link.trim() && !isPayLink(link)) return action.setError('The pay link has to start with https:// and have no spaces.')
    const fields = { paypal_me: handle || null, pay_link: link.trim() || null, pay_link_label: label.trim() || null }
    const saved = await action.run(async () => {
      if (settings) ok(await db().from('studio_settings').update(fields).eq('org_id', org.id))
      else ok(await db().from('studio_settings').insert({ ...fields, org_id: org.id }))
    })
    if (saved) {
      setPaypal(handle)
      setDone(true)
      onSaved()
    }
  }

  return (
    <section className="mt-12">
      <SectionTitle title="Paying from the client link" />
      <p className="mt-1 max-w-[62ch] text-sm text-muted">
        Clients see a Pay button for what’s due now, the deposit first and then the balance. When they say they’ve paid, it waits on the
        job for you to confirm. It only counts once you do. Stripe doesn’t take Jamaican businesses, so this works with PayPal, WiPay or
        any other pay page you already have.
      </p>
      <form onSubmit={submit} className="mt-3 grid gap-5">
        <fieldset disabled={readOnly} className="grid gap-5">
          <Field label="PayPal.me name" hint="The part after paypal.me/. The link fills in the amount and currency.">
            <input className="input" value={paypal} onChange={(e) => setPaypal(e.target.value)} maxLength={60} placeholder="fybastudio" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
            <Field label="Other pay link" hint="Your WiPay or bank payment page. It must start with https://.">
              <input className="input" value={link} onChange={(e) => setLink(e.target.value)} maxLength={500} inputMode="url" />
            </Field>
            <Field label="Button name">
              <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} placeholder="Pay by card" />
            </Field>
          </div>
        </fieldset>
        <ErrorNote message={action.error} />
        {done ? <Note>Saved. Client links show these now.</Note> : null}
        {readOnly ? null : (
          <div>
            <Button type="submit" variant="primary" busy={action.busy}>
              Save
            </Button>
          </div>
        )}
      </form>
    </section>
  )
}

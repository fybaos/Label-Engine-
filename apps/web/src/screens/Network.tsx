// Phase 8, industry network and radio: contacts, QR sign-ups at events, and
// DJ packs where every recipient gets their own watermarked copy and link.
import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Copy, Mail, MessageCircle, Printer } from 'lucide-react'
import { QrCode } from '../components/QrCode'
import { BackLink, Button, Empty, ErrorNote, Field, Loading, PageHeader, SectionTitle } from '../components/ui'
import { useAction, useLoad } from '../lib/hooks'
import {
  CONTACT_COLUMNS,
  CONTACT_KIND_LABELS,
  EVENT_COLUMNS,
  PACK_COLUMNS,
  PACK_FILE_COLUMNS,
  PACK_KIND_LABELS,
  PACK_SEND_COLUMNS,
  PACK_TRACK_COLUMNS,
  eventLink,
  fileSlug,
  packLink,
  packMessage,
  searchContacts,
  sha256Hex,
  type Contact,
  type ContactKind,
  type NetworkEvent,
  type Pack,
  type PackFile,
  type PackKind,
  type PackSend,
  type PackTrack,
} from '../lib/network'
import { decodeAudioFile, encodeMp3, formatSeconds } from '../lib/preview'
import { formatDay, formatInstantDay, whatsappLink } from '../lib/studio'
import { db, ok, rows } from '../lib/supabase'
import { deviceTimeZone } from '../lib/time'
import { embedMark, newMarkCode } from '../lib/tracemark'
import { useWorkspace } from '../workspace'
import { QuickLinks } from '../components/QuickLinks'
import { TracePage } from './Protect'

export interface NetworkData {
  contacts: Contact[]
  events: NetworkEvent[]
  packs: Pack[]
  tracks: PackTrack[]
  sends: PackSend[]
  files: PackFile[]
}

export function canRunNetwork(role: string): boolean {
  return role === 'label_admin' || role === 'artist_manager'
}

export function canSeeNetwork(role: string): boolean {
  return canRunNetwork(role) || role === 'compliance_legal'
}

export function useNetwork() {
  const { org } = useWorkspace()
  return useLoad<NetworkData>(async () => {
    const client = db()
    const q = (table: string, columns: string) => client.from(table).select(columns).eq('org_id', org.id).limit(5000)
    const [contacts, events, packs, tracks, sends, files] = await Promise.all([
      q('contacts', CONTACT_COLUMNS).order('name'),
      q('network_events', EVENT_COLUMNS).order('created_at', { ascending: false }),
      q('packs', PACK_COLUMNS).order('created_at', { ascending: false }),
      q('pack_tracks', PACK_TRACK_COLUMNS).order('position'),
      q('pack_sends', PACK_SEND_COLUMNS).order('sent_at'),
      q('pack_files', PACK_FILE_COLUMNS),
    ])
    return {
      contacts: rows<Contact>(contacts),
      events: rows<NetworkEvent>(events),
      packs: rows<Pack>(packs),
      tracks: rows<PackTrack>(tracks),
      sends: rows<PackSend>(sends),
      files: rows<PackFile>(files),
    }
  }, org.id)
}

export function NetworkScreen({ params }: { params: string[] }) {
  const { me } = useWorkspace()
  const network = useNetwork()
  if (!canSeeNetwork(me.role)) return <Empty title="The network is for label admins and managers" />
  if (!network.data) return network.error ? <ErrorNote message={network.error} /> : <Loading />
  const runs = canRunNetwork(me.role)
  const tab = params[0] ?? 'contacts'
  if (tab === 'packs' && params[1]) {
    return <PackPage packId={params[1]} data={network.data} runs={runs} reload={network.reload} loading={network.loading} />
  }
  if (tab === 'trace') return <TracePage data={network.data} />
  return (
    <div>
      <PageHeader title="Network" />
      <QuickLinks label="Outreach tools" links={[{ href: '#/tools/doc/pitch', text: 'Pitch email' }, { href: '#/tools/doc/press', text: 'Press release' }, { href: '#/tools/doc/onesheet', text: 'Artist one-sheet' }]} />
      <Tabs current={tab} />
      {tab === 'events' ? (
        <Events data={network.data} runs={runs} reload={network.reload} />
      ) : tab === 'packs' ? (
        <Packs data={network.data} runs={runs} reload={network.reload} />
      ) : (
        <Contacts data={network.data} runs={runs} reload={network.reload} />
      )}
    </div>
  )
}

function Tabs({ current }: { current: string }) {
  const tabs = [
    ['contacts', 'Contacts'],
    ['events', 'QR sign-up'],
    ['packs', 'DJ packs'],
  ] as const
  return (
    <nav className="mb-6 flex gap-1" aria-label="Network">
      {tabs.map(([key, label]) => (
        <a
          key={key}
          href={`#/network/${key}`}
          aria-current={current === key ? 'page' : undefined}
          className={`rounded-full px-3 py-1.5 text-sm font-medium ${current === key ? 'bg-primary text-on-primary' : 'bg-sunken text-muted hover:text-ink'}`}
        >
          {label}
        </a>
      ))}
    </nav>
  )
}

function useCopy(): [string | null, (text: string, key: string) => void] {
  const [copied, setCopied] = useState<string | null>(null)
  const copy = (text: string, key: string) => {
    const done = () => {
      setCopied(key)
      window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 2000)
    }
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, () => window.prompt('Copy this:', text))
    else window.prompt('Copy this:', text)
  }
  return [copied, copy]
}

// -----------------------------------------------------------------------------
// Contacts
// -----------------------------------------------------------------------------
const KINDS = Object.keys(CONTACT_KIND_LABELS) as ContactKind[]

function Contacts({ data, runs, reload }: { data: NetworkData; runs: boolean; reload: () => void }) {
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<ContactKind | 'all'>('all')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const list = useMemo(() => searchContacts(data.contacts, query, kind), [data.contacts, query, kind])
  const events = new Map(data.events.map((e) => [e.id, e.name]))

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <input className="input max-w-xs flex-1" type="search" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search contacts" />
        <select className="input w-auto" value={kind} onChange={(e) => setKind(e.target.value as ContactKind | 'all')} aria-label="Type">
          <option value="all">Everyone</option>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {CONTACT_KIND_LABELS[k]}
            </option>
          ))}
        </select>
        {runs && !adding ? (
          <Button variant="primary" onClick={() => setAdding(true)}>
            Add contact
          </Button>
        ) : null}
      </div>
      {adding ? <ContactForm onDone={(saved) => (setAdding(false), saved && reload())} /> : null}
      {list.length ? (
        <ul className="rows mt-4">
          {list.map((c) =>
            editing === c.id ? (
              <li key={c.id} className="py-3">
                <ContactForm contact={c} onDone={(saved) => (setEditing(null), saved && reload())} />
              </li>
            ) : (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{c.name}</span>
                  <span className="block text-sm text-muted">
                    {[CONTACT_KIND_LABELS[c.kind], c.outlet, c.city, c.source === 'qr' && c.event_id ? events.get(c.event_id) : null].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="text-sm text-muted">{c.email ?? (c.instagram ? `@${c.instagram}` : (c.phone ?? ''))}</span>
                {runs ? (
                  <Button variant="ghost" onClick={() => setEditing(c.id)}>
                    Edit
                  </Button>
                ) : null}
              </li>
            ),
          )}
        </ul>
      ) : (
        <div className="mt-6">
          <Empty title={data.contacts.length ? 'Nobody matches' : 'No contacts yet'} />
        </div>
      )}
    </div>
  )
}

function ContactForm({ contact, onDone }: { contact?: Contact; onDone: (saved: boolean) => void }) {
  const { org } = useWorkspace()
  const action = useAction()
  const [f, setF] = useState({
    name: contact?.name ?? '',
    kind: contact?.kind ?? ('dj' as ContactKind),
    outlet: contact?.outlet ?? '',
    city: contact?.city ?? '',
    country: contact?.country ?? '',
    email: contact?.email ?? '',
    phone: contact?.phone ?? '',
    instagram: contact?.instagram ?? '',
    notes: contact?.notes ?? '',
  })
  const set = (key: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [key]: e.target.value })

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!f.name.trim()) return action.setError('Add a name.')
    if (f.country && !/^[A-Za-z]{2}$/.test(f.country.trim())) return action.setError('Country is a two-letter code.')
    const fields = {
      name: f.name.trim(),
      kind: f.kind,
      outlet: f.outlet.trim() || null,
      city: f.city.trim() || null,
      country: f.country.trim() || null,
      email: f.email.trim() || null,
      phone: f.phone.trim() || null,
      instagram: f.instagram.trim().replace(/^@/, '') || null,
      notes: f.notes.trim() || null,
    }
    const saved = await action.run(async () => {
      if (contact) ok(await db().from('contacts').update(fields).eq('id', contact.id))
      else ok(await db().from('contacts').insert({ ...fields, org_id: org.id }))
    })
    if (saved) onDone(true)
  }

  async function remove() {
    if (!contact) return
    const done = await action.run(async () => ok(await db().from('contacts').delete().eq('id', contact.id)))
    if (done) onDone(true)
  }

  return (
    <form onSubmit={save} className="mt-3 grid gap-3 rounded-xl bg-sunken p-4 sm:grid-cols-2">
      <Field label="Name">
        <input className="input" value={f.name} onChange={set('name')} maxLength={120} />
      </Field>
      <Field label="Type">
        <select className="input" value={f.kind} onChange={set('kind')}>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {CONTACT_KIND_LABELS[k]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Station, outlet or company">
        <input className="input" value={f.outlet} onChange={set('outlet')} maxLength={160} />
      </Field>
      <div className="grid grid-cols-[1fr_5rem] gap-3">
        <Field label="City">
          <input className="input" value={f.city} onChange={set('city')} maxLength={120} />
        </Field>
        <Field label="Country">
          <input className="input uppercase" value={f.country} onChange={set('country')} maxLength={2} />
        </Field>
      </div>
      <Field label="Email">
        <input className="input" type="email" value={f.email} onChange={set('email')} maxLength={254} />
      </Field>
      <Field label="Phone or WhatsApp">
        <input className="input" type="tel" value={f.phone} onChange={set('phone')} maxLength={40} />
      </Field>
      <Field label="Instagram">
        <input className="input" value={f.instagram} onChange={set('instagram')} maxLength={31} placeholder="@" />
      </Field>
      <Field label="Notes">
        <input className="input" value={f.notes} onChange={set('notes')} maxLength={2000} />
      </Field>
      <ErrorNote message={action.error} />
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="submit" variant="primary" busy={action.busy}>
          Save
        </Button>
        <Button variant="ghost" onClick={() => onDone(false)}>
          Cancel
        </Button>
        {contact ? (
          <Button variant="danger" className="ml-auto" busy={action.busy} onClick={() => void remove()}>
            Delete
          </Button>
        ) : null}
      </div>
    </form>
  )
}

// -----------------------------------------------------------------------------
// QR sign-up at events
// -----------------------------------------------------------------------------
function Events({ data, runs, reload }: { data: NetworkData; runs: boolean; reload: () => void }) {
  const { org } = useWorkspace()
  const action = useAction()
  const [name, setName] = useState('')
  const [place, setPlace] = useState('')
  const [date, setDate] = useState('')
  const [showing, setShowing] = useState<string | null>(data.events.find((e) => e.open)?.id ?? null)
  const counts = new Map<string, number>()
  for (const c of data.contacts) if (c.event_id) counts.set(c.event_id, (counts.get(c.event_id) ?? 0) + 1)

  async function create(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return action.setError('Name the event.')
    const done = await action.run(async () =>
      ok(await db().from('network_events').insert({ org_id: org.id, name: name.trim(), place: place.trim() || null, happens_on: date || null })),
    )
    if (done) {
      setName('')
      setPlace('')
      setDate('')
      reload()
    }
  }

  async function toggle(e: NetworkEvent) {
    const done = await action.run(async () => ok(await db().from('network_events').update({ open: !e.open }).eq('id', e.id)))
    if (done) reload()
  }

  const current = data.events.find((e) => e.id === showing)

  return (
    <div>
      {runs ? (
        <form onSubmit={create} className="grid gap-3 sm:grid-cols-[1fr_1fr_10rem_auto] sm:items-end">
          <Field label="Event">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={160} placeholder="Sting showcase" />
          </Field>
          <Field label="Where">
            <input className="input" value={place} onChange={(e) => setPlace(e.target.value)} maxLength={160} />
          </Field>
          <Field label="When">
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Button type="submit" variant="primary" busy={action.busy}>
            Make QR
          </Button>
        </form>
      ) : null}
      <ErrorNote message={action.error} />

      {current ? (
        <section className="mt-8 grid place-items-center gap-3 rounded-2xl bg-sunken p-6 text-center print:bg-transparent">
          <p className="text-xl font-semibold">{current.name}</p>
          <div className="rounded-xl bg-white p-3">
            <QrCode text={eventLink(window.location.origin, current.capture_token)} size={240} label={`QR code for ${current.name}`} />
          </div>
          <p className="text-sm text-muted">Scan to leave your details for {org.name}</p>
          <button type="button" className="btn btn-ghost print:hidden" onClick={() => window.print()}>
            <Printer size={16} aria-hidden="true" /> Print
          </button>
        </section>
      ) : null}

      {data.events.length ? (
        <ul className="rows mt-8 print:hidden">
          {data.events.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setShowing(e.id)}>
                <span className="block font-medium">{e.name}</span>
                <span className="block text-sm text-muted">
                  {[e.place, e.happens_on ? formatDay(e.happens_on, true) : null, `${counts.get(e.id) ?? 0} signed up`].filter(Boolean).join(' · ')}
                </span>
              </button>
              <span className={`text-sm ${e.open ? 'text-ok' : 'text-muted'}`}>{e.open ? 'Open' : 'Closed'}</span>
              {runs ? (
                <Button variant="ghost" busy={action.busy} onClick={() => void toggle(e)}>
                  {e.open ? 'Close' : 'Reopen'}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : !runs ? (
        <Empty title="No events yet" />
      ) : null}
    </div>
  )
}

// -----------------------------------------------------------------------------
// DJ packs
// -----------------------------------------------------------------------------
const PACK_KINDS = Object.keys(PACK_KIND_LABELS) as PackKind[]

function Packs({ data, runs, reload }: { data: NetworkData; runs: boolean; reload: () => void }) {
  const { org } = useWorkspace()
  const action = useAction()
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState<PackKind>('dj_pack')

  async function create(event: FormEvent) {
    event.preventDefault()
    if (!title.trim()) return action.setError('Name the pack.')
    let id = ''
    const done = await action.run(async () => {
      const result = await db().from('packs').insert({ org_id: org.id, title: title.trim(), kind }).select('id').single()
      if (result.error) throw result.error
      id = (result.data as { id: string }).id
    })
    if (done) {
      reload()
      window.location.hash = `/network/packs/${id}`
    }
  }

  return (
    <div>
      {runs ? (
        <form onSubmit={create} className="grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
          <Field label="Pack">
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder="Hawt Of It DJ pack" />
          </Field>
          <Field label="Type">
            <select className="input" value={kind} onChange={(e) => setKind(e.target.value as PackKind)}>
              {PACK_KINDS.map((k) => (
                <option key={k} value={k}>
                  {PACK_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </Field>
          <Button type="submit" variant="primary" busy={action.busy}>
            New pack
          </Button>
        </form>
      ) : null}
      <ErrorNote message={action.error} />
      {data.packs.length ? (
        <ul className="rows mt-6">
          {data.packs.map((p) => {
            const sends = data.sends.filter((s) => s.pack_id === p.id)
            const downloaded = sends.filter((s) => s.downloads > 0).length
            return (
              <li key={p.id}>
                <a href={`#/network/packs/${p.id}`} className="flex items-center gap-4 py-3 hover:bg-hover">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{p.title}</span>
                    <span className="block text-sm text-muted">{PACK_KIND_LABELS[p.kind]}</span>
                  </span>
                  <span className="text-sm text-muted tabular-nums">
                    {downloaded}/{sends.length} downloaded
                  </span>
                </a>
              </li>
            )
          })}
        </ul>
      ) : (
        <div className="mt-6">
          <Empty title="No packs yet" />
        </div>
      )}
      {data.packs.length ? (
        <p className="mt-8 text-sm">
          <a className="font-medium underline underline-offset-2" href="#/network/trace">
            Trace a leaked copy
          </a>
        </p>
      ) : null}
    </div>
  )
}

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-10">
      <SectionTitle title={title} action={aside} />
      <div className="mt-2">{children}</div>
    </section>
  )
}

interface Original {
  file: File
  sha256: string
}

function PackPage({ packId, data, runs, reload, loading }: { packId: string; data: NetworkData; runs: boolean; reload: () => void; loading: boolean }) {
  const pack = data.packs.find((p) => p.id === packId)
  // Originals stay on this device for this visit; only marked copies are uploaded.
  const [originals, setOriginals] = useState<Record<string, Original>>({})
  if (!pack) {
    if (loading) return <Loading />
    return (
      <div>
        <BackLink href="#/network/packs">DJ packs</BackLink>
        <Empty title="This pack isn’t here" />
      </div>
    )
  }
  const tracks = data.tracks.filter((t) => t.pack_id === pack.id)
  const sends = data.sends.filter((s) => s.pack_id === pack.id)

  return (
    <div>
      <BackLink href="#/network/packs">DJ packs</BackLink>
      <PageHeader title={pack.title}>{PACK_KIND_LABELS[pack.kind]}</PageHeader>
      <PackTracks pack={pack} tracks={tracks} sends={sends} runs={runs} reload={reload} originals={originals} setOriginals={setOriginals} />
      <PackSendForm pack={pack} tracks={tracks} data={data} runs={runs} reload={reload} originals={originals} setOriginals={setOriginals} />
      <PackRecipients pack={pack} data={data} sends={sends} runs={runs} reload={reload} />
    </div>
  )
}

function PackTracks({
  pack,
  tracks,
  sends,
  runs,
  reload,
  originals,
  setOriginals,
}: {
  pack: Pack
  tracks: PackTrack[]
  sends: PackSend[]
  runs: boolean
  reload: () => void
  originals: Record<string, Original>
  setOriginals: (o: Record<string, Original>) => void
}) {
  const action = useAction()
  const [title, setTitle] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [progress, setProgress] = useState<string | null>(null)

  async function add(event: FormEvent) {
    event.preventDefault()
    if (!file) return action.setError('Pick the file.')
    const name = title.trim() || file.name.replace(/\.[^.]+$/, '')
    let id = ''
    let sha = ''
    const done = await action.run(async () => {
      setProgress('Reading…')
      const decoded = await decodeAudioFile(file)
      sha = await sha256Hex(file)
      const result = await db()
        .from('pack_tracks')
        .insert({ org_id: pack.org_id, pack_id: pack.id, title: name.slice(0, 160), position: tracks.length + 1, duration_seconds: Math.round(decoded.duration * 100) / 100, file_sha256: sha })
        .select('id')
        .single()
      if (result.error) throw result.error
      id = (result.data as { id: string }).id
    })
    setProgress(null)
    if (done) {
      setOriginals({ ...originals, [id]: { file, sha256: sha } })
      setTitle('')
      setFile(null)
      reload()
    }
  }

  async function remove(id: string) {
    const done = await action.run(async () => ok(await db().from('pack_tracks').delete().eq('id', id)))
    if (done) reload()
  }

  return (
    <Section title="Tracks">
      {tracks.length ? (
        <ul className="rows">
          {tracks.map((t) => (
            <li key={t.id} className="flex items-center gap-4 py-2">
              <span className="min-w-0 flex-1 font-medium">{t.title}</span>
              <span className="text-sm text-muted tabular-nums">{formatSeconds(t.duration_seconds)}</span>
              {runs && !sends.length ? (
                <Button variant="ghost" busy={action.busy} onClick={() => void remove(t.id)}>
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted">No tracks yet.</p>
      )}
      {runs && !sends.length ? (
        <form onSubmit={add} className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label="Title">
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder="Hawt Of It (Clean)" />
          </Field>
          <Field label="Full-quality file">
            <input className="input" type="file" accept="audio/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
          <Button type="submit" variant="quiet" busy={action.busy}>
            {progress ?? 'Add track'}
          </Button>
        </form>
      ) : null}
      <ErrorNote message={action.error} />
    </Section>
  )
}

function PackSendForm({
  pack,
  tracks,
  data,
  runs,
  reload,
  originals,
  setOriginals,
}: {
  pack: Pack
  tracks: PackTrack[]
  data: NetworkData
  runs: boolean
  reload: () => void
  originals: Record<string, Original>
  setOriginals: (o: Record<string, Original>) => void
}) {
  const action = useAction()
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<string | null>(null)
  const already = new Set(data.sends.filter((s) => s.pack_id === pack.id).map((s) => s.contact_id))
  const choices = searchContacts(data.contacts, query, 'all').filter((c) => !already.has(c.id))
  const missing = tracks.filter((t) => !originals[t.id])
  if (!runs || !tracks.length) return null

  async function pickOriginal(track: PackTrack, file: File | undefined) {
    if (!file) return
    const sha = await sha256Hex(file)
    if (track.file_sha256 && sha !== track.file_sha256) {
      action.setError(`That isn’t the same file as “${track.title}”.`)
      return
    }
    action.setError(null)
    setOriginals({ ...originals, [track.id]: { file, sha256: sha } })
  }

  async function makeCopies() {
    const people = data.contacts.filter((c) => picked.has(c.id))
    const done = await action.run(async () => {
      const decoded = new Map<string, Awaited<ReturnType<typeof decodeAudioFile>>>()
      for (const t of tracks) decoded.set(t.id, await decodeAudioFile(originals[t.id]!.file))
      let n = 0
      for (const person of people) {
        n++
        let send: { id: string } | null = null
        let code = ''
        for (let attempt = 0; attempt < 3 && !send; attempt++) {
          code = newMarkCode()
          const result = await db().from('pack_sends').insert({ org_id: pack.org_id, pack_id: pack.id, contact_id: person.id, mark_code: code }).select('id').single()
          if (!result.error) send = result.data as { id: string }
          else if (!/mark_code/.test(result.error.message)) throw result.error
        }
        if (!send) throw new Error('Couldn’t make a code for this copy. Try again.')
        for (const t of tracks) {
          setStatus(`${person.name}: ${t.title} (${n} of ${people.length})`)
          const audio = decoded.get(t.id)!
          const marked = embedMark(audio.channels, code)
          const blob = await encodeMp3(marked, audio.sampleRate, 320)
          const path = `${pack.storage_key}/${crypto.randomUUID()}/${fileSlug(t.title)}.mp3`
          const upload = await db().storage.from('packs').upload(path, blob, { contentType: 'audio/mpeg', upsert: false })
          if (upload.error) throw upload.error
          ok(await db().from('pack_files').insert({ org_id: pack.org_id, send_id: send.id, track_id: t.id, path }))
        }
      }
    })
    setStatus(null)
    if (done) {
      setPicked(new Set())
      reload()
    }
  }

  return (
    <Section title="Send to">
      <input className="input max-w-xs" type="search" placeholder="Search contacts" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search contacts" />
      {choices.length ? (
        <ul className="mt-2 grid max-h-72 gap-0.5 overflow-auto">
          {choices.map((c) => (
            <li key={c.id}>
              <label className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-hover">
                <input
                  type="checkbox"
                  className="check"
                  checked={picked.has(c.id)}
                  onChange={(e) => {
                    const next = new Set(picked)
                    if (e.target.checked) next.add(c.id)
                    else next.delete(c.id)
                    setPicked(next)
                  }}
                />
                <span className="font-medium">{c.name}</span>
                <span className="text-sm text-muted">{[CONTACT_KIND_LABELS[c.kind], c.outlet].filter(Boolean).join(' · ')}</span>
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-muted">Everyone has a copy, or nobody matches.</p>
      )}

      {picked.size && missing.length ? (
        <div className="mt-4 grid gap-2 rounded-xl bg-sunken p-4">
          <p className="text-sm">Pick the original files again. They stay on this device.</p>
          {missing.map((t) => (
            <Field key={t.id} label={t.title}>
              <input className="input" type="file" accept="audio/*" onChange={(e) => void pickOriginal(t, e.target.files?.[0])} />
            </Field>
          ))}
        </div>
      ) : null}

      {picked.size ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button variant="primary" busy={action.busy} disabled={missing.length > 0} onClick={() => void makeCopies()}>
            Make {picked.size} cop{picked.size === 1 ? 'y' : 'ies'}
          </Button>
          {status ? <span className="text-sm text-muted" role="status">{status}</span> : null}
        </div>
      ) : null}
      <ErrorNote message={action.error} />
    </Section>
  )
}

function PackRecipients({ pack, data, sends, runs, reload }: { pack: Pack; data: NetworkData; sends: PackSend[]; runs: boolean; reload: () => void }) {
  const { org } = useWorkspace()
  const action = useAction()
  const [copied, copy] = useCopy()
  const zone = useMemo(deviceTimeZone, [])
  if (!sends.length) return null

  async function turnOff(send: PackSend) {
    const done = await action.run(async () => ok(await db().from('pack_sends').update({ revoked_at: new Date().toISOString() }).eq('id', send.id)))
    if (done) reload()
  }

  return (
    <Section title="Copies" aside={<span className="text-sm text-muted tabular-nums">{sends.filter((s) => s.downloads).length}/{sends.length} downloaded</span>}>
      <ul className="rows">
        {sends.map((s) => {
          const person = data.contacts.find((c) => c.id === s.contact_id)
          const link = packLink(window.location.origin, s.token)
          const message = packMessage(person?.name ?? '', pack.title, org.name, link)
          const wa = whatsappLink(person?.phone, message)
          return (
            <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
              <span className="min-w-0 flex-1">
                <span className={`block font-medium ${s.revoked_at ? 'line-through text-faint' : ''}`}>{person?.name ?? 'Removed contact'}</span>
                <span className="block text-sm text-muted">
                  {s.revoked_at
                    ? 'Link off'
                    : s.downloads
                      ? `Downloaded ${s.downloads}× · last ${formatInstantDay(s.last_download_at!, zone)}`
                      : s.opens
                        ? 'Opened, not downloaded'
                        : 'Not opened'}
                </span>
              </span>
              {!s.revoked_at ? (
                <span className="flex gap-1">
                  <Button variant="ghost" onClick={() => copy(message, s.id)} aria-label="Copy message with link">
                    <Copy size={16} aria-hidden="true" /> {copied === s.id ? 'Copied' : 'Copy'}
                  </Button>
                  {wa ? (
                    <a className="btn btn-ghost" href={wa} target="_blank" rel="noreferrer" aria-label="Send on WhatsApp">
                      <MessageCircle size={16} aria-hidden="true" />
                    </a>
                  ) : null}
                  {person?.email ? (
                    <a className="btn btn-ghost" href={`mailto:${person.email}?subject=${encodeURIComponent(pack.title)}&body=${encodeURIComponent(message)}`} aria-label="Send by email">
                      <Mail size={16} aria-hidden="true" />
                    </a>
                  ) : null}
                  {runs ? (
                    <Button variant="ghost" busy={action.busy} onClick={() => void turnOff(s)}>
                      Turn off
                    </Button>
                  ) : null}
                </span>
              ) : null}
            </li>
          )
        })}
      </ul>
      <ErrorNote message={action.error} />
    </Section>
  )
}

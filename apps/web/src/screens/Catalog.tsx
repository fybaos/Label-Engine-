import { lazy, useMemo, useState, type ChangeEvent, type FormEvent } from 'react'
import { ArrowLeft, ChevronDown, ChevronRight } from 'lucide-react'
import { artistColour, Button, Dot, Empty, ErrorNote, Field, Loading, PageHeader } from '../components/ui'
import {
  cleanCode,
  COLUMNS,
  formatIsrc,
  isIsrc,
  isUpc,
  issueSummary,
  recordingIssues,
  releaseIssues,
  releaseTracks,
  RELEASE_STATUS_LABELS,
  RELEASE_TYPE_LABELS,
  type CatalogData,
  type Issue,
  type Release,
  type ReleaseStatus,
  type ReleaseType,
} from '../lib/catalog'
import { useAction, useLoad, type Loaded } from '../lib/hooks'
import { runSymphonicImport } from '../lib/importSymphonic'
import { planSymphonicImport, readSymphonicEarnings, type ImportPlan } from '../lib/symphonic'
import { managesArtist } from '../lib/roles'
import { db, ok, rows } from '../lib/supabase'
import { friendlyError } from '../lib/text'
import type { Artist } from '../lib/types'
import { useWorkspace } from '../workspace'
import { TrackPanel } from './Track'
import { LaunchPage } from './Launch'

// The clip maker is big and rarely opened, so it loads on its own.
const ClipMaker = lazy(() => import('./Clip').then((m) => ({ default: m.ClipMaker })))
import { NumbersPage } from './Numbers'
import { ContractXrayPage, SocietyExportsPage } from './Rights'
import { AddArtist } from './Artists'
import { artworkPublicUrl } from '../lib/artwork'
import { daysBetween, dayKey, deviceTimeZone } from '../lib/time'

export function useCatalogData(): Loaded<CatalogData> {
  const { org } = useWorkspace()
  return useLoad<CatalogData>(async () => {
    const client = db()
    const q = (table: string, columns: string) => client.from(table).select(columns).eq('org_id', org.id).limit(5000)
    const [releases, works, recordings, tracks, writers, credits, registrations, parties] = await Promise.all([
      q('releases', COLUMNS.releases).order('release_date', { ascending: false, nullsFirst: true }),
      q('works', COLUMNS.works),
      q('recordings', COLUMNS.recordings),
      q('release_tracks', COLUMNS.tracks),
      q('work_writers', COLUMNS.writers),
      q('credits', COLUMNS.credits),
      q('registrations', COLUMNS.registrations),
      q('parties', COLUMNS.parties).order('name'),
    ])
    return {
      releases: rows(releases),
      works: rows(works),
      recordings: rows(recordings),
      tracks: rows(tracks),
      writers: rows(writers),
      credits: rows(credits),
      registrations: rows(registrations),
      parties: rows(parties),
    }
  }, org.id)
}

function formatDate(iso: string | null): string {
  if (!iso) return 'No date yet'
  const [y, m, d] = iso.split('-').map(Number)
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)),
  )
}

function initialsOf(title: string): string {
  return (
    title
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('') || '?'
  )
}

/** The release's artwork, or its initials on the artist's colour until artwork is uploaded. */
export function ReleaseTile({
  release,
  size = 48,
}: {
  release: Pick<Release, 'id' | 'artist_id' | 'title'> & Partial<Pick<Release, 'artwork_small_path'>>
  size?: number
}) {
  const art = artworkPublicUrl(release.artwork_small_path)
  if (art) {
    return <img src={art} alt="" aria-hidden="true" width={size} height={size} loading="lazy" className="flex-none rounded-lg object-cover" style={{ width: size, height: size }} />
  }
  return (
    <span
      aria-hidden="true"
      className="inline-grid flex-none place-content-center rounded-lg font-semibold text-white"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.34),
        background: `linear-gradient(135deg, ${artistColour(release.artist_id)}, color-mix(in srgb, ${artistColour(release.artist_id)} 55%, #000))`,
      }}
    >
      {initialsOf(release.title)}
    </span>
  )
}

function StatusBadge({ status }: { status: ReleaseStatus }) {
  const live = status === 'live'
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium ${
        live ? 'border-transparent bg-[color-mix(in_srgb,var(--dot-green)_16%,transparent)] text-ok' : 'border-line-strong text-muted'
      }`}
    >
      {live ? <Dot tone="green" /> : null}
      {RELEASE_STATUS_LABELS[status]}
    </span>
  )
}

export function IssueList({ issues, empty = 'Nothing missing. Ready to earn everywhere it can.' }: { issues: Issue[]; empty?: string }) {
  if (!issues.length) {
    return (
      <p className="flex items-center gap-2 text-sm text-ok">
        <Dot tone="green" />
        {empty}
      </p>
    )
  }
  return (
    <ul className="grid gap-1.5">
      {issues.map((issue) => (
        <li key={issue.key} className="flex items-start gap-2 text-sm">
          <span className="mt-1.5">
            <Dot tone={issue.level === 'blocker' ? 'red' : 'amber'} />
          </span>
          <span>{issue.text}</span>
        </li>
      ))}
    </ul>
  )
}

export function CatalogScreen({ params }: { params: string[] }) {
  const catalog = useCatalogData()
  if (!catalog.data) {
    return catalog.error ? <ErrorNote message={catalog.error} /> : <Loading label="Loading your catalog" />
  }
  if (params[0] === 'numbers') return <NumbersPage data={catalog.data} />
  if (params[0] === 'societies') return <SocietyExportsPage data={catalog.data} />
  if (params[0] === 'contracts') return <ContractXrayPage />
  if (params[0] && params[1] === 'clip') {
    const release = catalog.data.releases.find((r) => r.id === params[0])
    if (release) return <ClipMaker release={release} />
  }
  if (params[0] && params[1] === 'launch') {
    const release = catalog.data.releases.find((r) => r.id === params[0])
    if (release) return <LaunchPage release={release} data={catalog.data} reload={catalog.reload} />
  }
  if (params[0]) return <ReleasePage releaseId={params[0]} data={catalog.data} reload={catalog.reload} />
  return <ReleaseList data={catalog.data} reload={catalog.reload} />
}

function ReleaseList({ data, reload }: { data: CatalogData; reload: () => void }) {
  const { me, artists, myLinks, artistById } = useWorkspace()
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const manageable = artists.filter((a) => managesArtist(me.role, a.id, myLinks))
  const issues = useMemo(() => new Map(data.releases.map((r) => [r.id, releaseIssues(r, data)])), [data])
  const totalOpen = [...issues.values()].reduce((n, list) => n + list.length, 0)

  return (
    <div>
      <PageHeader title="Catalog">
        {data.releases.length
          ? `${data.releases.length} release${data.releases.length === 1 ? '' : 's'}. ${
              totalOpen ? `${totalOpen} things to fix so every play gets paid.` : 'Everything is in place.'
            }`
          : 'Every release, track, songwriter split and registration, with a list of what each one is missing.'}
      </PageHeader>

      {manageable.length > 0 && !adding && !importing ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => setAdding(true)}>
            Add a release
          </Button>
          {me.role === 'label_admin' ? (
            <Button variant="quiet" onClick={() => setImporting(true)}>
              Import from Symphonic
            </Button>
          ) : null}
          <a className="btn btn-quiet" href="#/catalog/numbers">
            Numbers
          </a>
          <a className="btn btn-quiet" href="#/catalog/societies">
            Society files
          </a>
          <a className="btn btn-quiet" href="#/catalog/contracts">
            Contract check
          </a>
        </div>
      ) : !adding && !importing ? (
        <a className="btn btn-quiet" href="#/catalog/numbers">
          Numbers
        </a>
      ) : null}
      {adding ? <AddRelease artists={manageable} onDone={(created) => (created ? reload() : setAdding(false))} /> : null}
      {importing ? (
        <ImportSymphonic
          data={data}
          onClose={(changed) => {
            setImporting(false)
            if (changed) reload()
          }}
        />
      ) : null}

      {data.releases.length === 0 ? (
        <div className="mt-6">
          <Empty title="No releases yet">
            {manageable.length
              ? 'Add your next single, or bring in everything that\u2019s out already with Import from Symphonic.'
              : artists.length
                ? 'Your label hasn’t added releases for your artists yet.'
                : me.role === 'label_admin' || me.role === 'artist_manager'
                  ? 'First, the artist these songs are by. Most producers start with themselves.'
                  : 'A label admin adds the artists first.'}
          </Empty>
          {!artists.length && (me.role === 'label_admin' || me.role === 'artist_manager') ? (
            <div className="mt-4">
              <AddArtist onDone={() => undefined} />
            </div>
          ) : null}
        </div>
      ) : (
        <ul className="rows mt-6">
          {data.releases.map((release) => {
            const list = issues.get(release.id) ?? []
            const artist = artistById.get(release.artist_id)
            return (
              <li key={release.id}>
                <a
                  href={`#/catalog/${release.id}`}
                  className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-3 hover:bg-hover"
                >
                  <ReleaseTile release={release} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">
                      {release.title}
                      {release.version ? <span className="font-normal text-muted"> ({release.version})</span> : null}
                    </p>
                    <p className="truncate text-sm text-muted">
                      {[artist?.name ?? 'Artist', RELEASE_TYPE_LABELS[release.release_type], formatDate(release.release_date)].join(', ')}
                    </p>
                    <p className="truncate text-xs tabular-nums text-faint">{release.upc ? `UPC ${release.upc}` : 'No UPC yet'}</p>
                  </div>
                  <div className="flex flex-none flex-col items-end gap-1">
                    <StatusBadge status={release.status} />
                    <span className={`text-xs font-medium ${list.length ? 'text-warn' : 'text-ok'}`}>{issueSummary(list)}</span>
                  </div>
                </a>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function AddRelease({ artists, onDone }: { artists: Artist[]; onDone: (created: boolean) => void }) {
  const { org } = useWorkspace()
  const [title, setTitle] = useState('')
  const [artistId, setArtistId] = useState(artists[0]?.id ?? '')
  const [type, setType] = useState<ReleaseType>('single')
  const [date, setDate] = useState('')
  const [distributor, setDistributor] = useState('Symphonic')
  const action = useAction()

  async function add(event: FormEvent) {
    event.preventDefault()
    if (!title.trim()) return action.setError('Give the release a title.')
    const done = await action.run(async () => {
      ok(
        await db()
          .from('releases')
          .insert({
            org_id: org.id,
            artist_id: artistId,
            title: title.trim(),
            release_type: type,
            release_date: date || null,
            distributor: distributor.trim() || null,
          }),
      )
    })
    if (done) onDone(true)
  }

  return (
    <form onSubmit={add} className="grid gap-4 rounded-xl border border-line bg-sunken p-4 sm:grid-cols-2" noValidate>
      <Field label="Release title" className="sm:col-span-2">
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} autoFocus />
      </Field>
      <Field label="Main artist">
        <select className="input" value={artistId} onChange={(e) => setArtistId(e.target.value)}>
          {artists.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Type" hint="Riddim: one beat, many artists' songs.">
        <select className="input" value={type} onChange={(e) => setType(e.target.value as ReleaseType)}>
          {(Object.keys(RELEASE_TYPE_LABELS) as ReleaseType[]).map((t) => (
            <option key={t} value={t}>
              {RELEASE_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Release date">
        <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field label="Distributor">
        <input className="input" value={distributor} onChange={(e) => setDistributor(e.target.value)} maxLength={80} />
      </Field>
      <div className="sm:col-span-2">
        <ErrorNote message={action.error} />
      </div>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" variant="primary" busy={action.busy}>
          Add release
        </Button>
        <Button variant="ghost" onClick={() => onDone(false)}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function ReleasePage({ releaseId, data, reload }: { releaseId: string; data: CatalogData; reload: () => void }) {
  const { me, myLinks, artistById } = useWorkspace()
  const release = data.releases.find((r) => r.id === releaseId)
  const [openTrack, setOpenTrack] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)

  if (!release) {
    return (
      <div>
        <BackLink />
        <Empty title="Release not found">It may have been deleted, or you don&rsquo;t have access to it.</Empty>
      </div>
    )
  }

  const canManage = managesArtist(me.role, release.artist_id, myLinks)
  const artist = artistById.get(release.artist_id)
  const issues = releaseIssues(release, data)
  const tracks = releaseTracks(release, data)

  return (
    <div>
      <BackLink />
      <header className="mb-6 flex items-start gap-4">
        <ReleaseTile release={release} size={72} />
        <div className="min-w-0 flex-1">
          <h1 className="text-[1.75rem] leading-tight md:text-[2rem]">
            {release.title}
            {release.version ? <span className="font-normal text-muted"> ({release.version})</span> : null}
          </h1>
          <p className="mt-1 text-muted">
            {[artist?.name ?? 'Artist', RELEASE_TYPE_LABELS[release.release_type], formatDate(release.release_date)].join(', ')}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={release.status} />
            {release.upc ? <span className="text-xs tabular-nums text-faint">UPC {release.upc}</span> : null}
            {release.distributor ? <span className="text-xs text-faint">via {release.distributor}</span> : null}
          </div>
        </div>
      </header>

      <section className="mb-8 rounded-xl border border-line p-4">
        <h2 className="mb-2 text-[0.9375rem]">What&rsquo;s missing</h2>
        <IssueList issues={issues} />
      </section>

      <LaunchCallout release={release} />

      {canManage ? (
        <section className="mb-8">
          <button
            type="button"
            className="flex items-center gap-1.5 text-[0.9375rem] font-semibold"
            aria-expanded={editing}
            onClick={() => setEditing((v) => !v)}
          >
            {editing ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
            Release details
          </button>
          {editing ? <ReleaseDetails release={release} onSaved={reload} /> : null}
        </section>
      ) : null}

      <section>
        <div className="flex items-center gap-2 pb-1">
          <h2 className="text-[0.9375rem]">Tracks</h2>
          <span className="text-sm tabular-nums text-faint">{tracks.length}</span>
        </div>
        {tracks.length ? (
          <ul className="rows">
            {tracks.map(({ track, recording }) => {
              if (!recording) return null
              const open = openTrack === track.id
              const trackIssues = recordingIssues(recording, data)
              return (
                <li key={track.id}>
                  <button
                    type="button"
                    className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-3 text-left hover:bg-hover"
                    aria-expanded={open}
                    onClick={() => setOpenTrack(open ? null : track.id)}
                  >
                    <span className="w-6 flex-none text-right text-sm tabular-nums text-faint">{track.track_number}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {recording.title}
                        {recording.version ? <span className="font-normal text-muted"> ({recording.version})</span> : null}
                        {recording.explicit ? (
                          <span className="ml-1.5 rounded border border-line-strong px-1 text-[0.625rem] font-semibold text-muted" title="Explicit">
                            E
                          </span>
                        ) : null}
                      </span>
                      <span className="block truncate text-xs tabular-nums text-faint">
                        {recording.isrc ? formatIsrc(recording.isrc) : 'No ISRC yet'}
                        {recording.artist_id !== release.artist_id ? `, ${artistById.get(recording.artist_id)?.name ?? ''}` : ''}
                      </span>
                    </span>
                    <span className={`flex-none text-xs font-medium ${trackIssues.length ? 'text-warn' : 'text-ok'}`}>
                      {issueSummary(trackIssues)}
                    </span>
                  </button>
                  {open ? (
                    <TrackPanel
                      track={track}
                      recording={recording}
                      release={release}
                      data={data}
                      canManage={canManage}
                      onChanged={reload}
                    />
                  ) : null}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="py-3 text-sm text-muted">No tracks on this release yet.</p>
        )}
        {canManage ? <AddTrack release={release} data={data} onAdded={reload} /> : null}
      </section>
    </div>
  )
}

function LaunchCallout({ release }: { release: Release }) {
  const today = dayKey(new Date(), deviceTimeZone())
  const days = release.release_date ? daysBetween(today, release.release_date) : null
  const when =
    days === null ? 'Set a release date and the launch plan lays itself out from it.' : days > 0 ? `Out in ${days} day${days === 1 ? '' : 's'}.` : days === 0 ? 'Out today.' : 'Out now.'
  const link = release.link_live ? 'Smart link live.' : release.link_slug ? 'Smart link not live yet.' : 'No smart link yet.'
  return (
    <section className="mb-8 flex flex-wrap items-center gap-3 rounded-xl bg-sunken px-4 py-3">
      <div className="min-w-0 flex-1">
        <h2 className="text-[0.9375rem]">Launch</h2>
        <p className="text-sm text-muted">
          {when} {link}
        </p>
      </div>
      <a className="btn btn-quiet" href={`#/catalog/${release.id}/launch`}>
        Open the launch plan
      </a>
      <a className="btn btn-ghost" href={`#/catalog/${release.id}/clip`}>
        Make a clip
      </a>
    </section>
  )
}

function BackLink() {
  return (
    <a href="#/catalog" className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-ink">
      <ArrowLeft size={16} aria-hidden="true" />
      Catalog
    </a>
  )
}

function ReleaseDetails({ release, onSaved }: { release: Release; onSaved: () => void }) {
  const [title, setTitle] = useState(release.title)
  const [version, setVersion] = useState(release.version ?? '')
  const [type, setType] = useState<ReleaseType>(release.release_type)
  const [status, setStatus] = useState<ReleaseStatus>(release.status)
  const [date, setDate] = useState(release.release_date ?? '')
  const [upc, setUpc] = useState(release.upc ?? '')
  const [catalogNumber, setCatalogNumber] = useState(release.catalog_number ?? '')
  const [distributor, setDistributor] = useState(release.distributor ?? '')
  const [labelName, setLabelName] = useState(release.label_name ?? '')
  const [notes, setNotes] = useState(release.notes ?? '')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const action = useAction()

  async function save(event: FormEvent) {
    event.preventDefault()
    const cleanUpc = cleanCode(upc)
    if (!title.trim()) return action.setError('The release needs a title.')
    if (cleanUpc && !isUpc(cleanUpc)) return action.setError('A UPC is 12 to 14 digits.')
    const done = await action.run(async () => {
      ok(
        await db()
          .from('releases')
          .update({
            title: title.trim(),
            version: version.trim() || null,
            release_type: type,
            status,
            release_date: date || null,
            upc: cleanUpc || null,
            catalog_number: catalogNumber.trim() || null,
            distributor: distributor.trim() || null,
            label_name: labelName.trim() || null,
            notes: notes.trim() || null,
          })
          .eq('id', release.id),
      )
    })
    if (done) onSaved()
  }

  async function remove() {
    const done = await action.run(async () => {
      ok(await db().from('releases').delete().eq('id', release.id))
    })
    if (done) {
      window.location.hash = '/catalog'
      onSaved()
    }
  }

  return (
    <form onSubmit={save} className="mt-3 grid gap-4 rounded-xl border border-line bg-sunken p-4 sm:grid-cols-2" noValidate>
      <Field label="Title">
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
      </Field>
      <Field label="Version" hint="e.g. Deluxe, Remixes">
        <input className="input" value={version} onChange={(e) => setVersion(e.target.value)} maxLength={100} />
      </Field>
      <Field label="Type">
        <select className="input" value={type} onChange={(e) => setType(e.target.value as ReleaseType)}>
          {(Object.keys(RELEASE_TYPE_LABELS) as ReleaseType[]).map((t) => (
            <option key={t} value={t}>
              {RELEASE_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Status">
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value as ReleaseStatus)}>
          {(Object.keys(RELEASE_STATUS_LABELS) as ReleaseStatus[]).map((s) => (
            <option key={s} value={s}>
              {RELEASE_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Release date">
        <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field label="UPC" hint="12 to 14 digits, from your distributor.">
        <input className="input tabular-nums" inputMode="numeric" value={upc} onChange={(e) => setUpc(e.target.value)} />
      </Field>
      <Field label="Catalog number">
        <input className="input" value={catalogNumber} onChange={(e) => setCatalogNumber(e.target.value)} maxLength={40} />
      </Field>
      <Field label="Distributor">
        <input className="input" value={distributor} onChange={(e) => setDistributor(e.target.value)} maxLength={80} />
      </Field>
      <Field label="Label name on the release" className="sm:col-span-2">
        <input className="input" value={labelName} onChange={(e) => setLabelName(e.target.value)} maxLength={120} />
      </Field>
      <Field label="Notes" className="sm:col-span-2">
        <textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={4000} />
      </Field>
      <div className="sm:col-span-2">
        <ErrorNote message={action.error} />
      </div>
      {confirmDelete ? (
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <span className="text-sm">Delete this release? Its tracks stay in your catalog. This can&rsquo;t be undone.</span>
          <Button variant="danger" onClick={() => void remove()} busy={action.busy}>
            Delete release
          </Button>
          <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
            Keep it
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" variant="primary" busy={action.busy}>
            Save details
          </Button>
          <Button variant="danger" className="ml-auto" onClick={() => setConfirmDelete(true)}>
            Delete
          </Button>
        </div>
      )}
    </form>
  )
}

function AddTrack({ release, data, onAdded }: { release: Release; data: CatalogData; onAdded: () => void }) {
  const { org, me, artists, myLinks } = useWorkspace()
  const existing = releaseTracks(release, data)
  const nextNumber = existing.reduce((n, t) => Math.max(n, t.track.track_number), 0) + 1
  const [open, setOpen] = useState(existing.length === 0)
  const [title, setTitle] = useState(existing.length === 0 ? release.title : '')
  const [version, setVersion] = useState('')
  const [isrc, setIsrc] = useState('')
  const [explicit, setExplicit] = useState(false)
  const [artistId, setArtistId] = useState(release.artist_id)
  const action = useAction()
  const trackArtists = artists.filter((a) => a.id === release.artist_id || managesArtist(me.role, a.id, myLinks))

  async function add(event: FormEvent) {
    event.preventDefault()
    const code = cleanCode(isrc)
    if (!title.trim()) return action.setError('Give the track a title.')
    if (code && !isIsrc(code)) return action.setError('An ISRC looks like US-ABC-26-00001: 12 letters and numbers.')
    const done = await action.run(async () => {
      const client = db()
      // The song (composition) behind the recording, so splits and registrations have a home.
      const work = rows<{ id: string }>(
        await client.from('works').insert({ org_id: org.id, artist_id: artistId, title: title.trim() }).select('id'),
      )[0]
      const recording = rows<{ id: string }>(
        await client
          .from('recordings')
          .insert({
            org_id: org.id,
            artist_id: artistId,
            work_id: work?.id ?? null,
            title: title.trim(),
            version: version.trim() || null,
            isrc: code || null,
            explicit,
          })
          .select('id'),
      )[0]
      if (!recording) throw new Error('The track wasn’t saved. Try again.')
      ok(
        await client
          .from('release_tracks')
          .insert({ org_id: org.id, release_id: release.id, recording_id: recording.id, track_number: nextNumber }),
      )
    })
    if (done) {
      setTitle('')
      setVersion('')
      setIsrc('')
      setExplicit(false)
      onAdded()
    }
  }

  if (!open) {
    return (
      <div className="mt-3">
        <Button variant="quiet" onClick={() => setOpen(true)}>
          Add a track
        </Button>
      </div>
    )
  }

  return (
    <form onSubmit={add} className="mt-3 grid gap-4 rounded-xl border border-line bg-sunken p-4 sm:grid-cols-2" noValidate>
      <p className="text-sm font-semibold sm:col-span-2">Track {nextNumber}</p>
      <Field label="Title">
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
      </Field>
      <Field label="Version" hint="e.g. Clean, Instrumental, Radio Edit">
        <input className="input" value={version} onChange={(e) => setVersion(e.target.value)} maxLength={100} />
      </Field>
      <Field label="ISRC" hint="From your distributor. You can add it later.">
        <input className="input uppercase tabular-nums" value={isrc} onChange={(e) => setIsrc(e.target.value)} />
      </Field>
      <Field label="Artist on this track">
        <select className="input" value={artistId} onChange={(e) => setArtistId(e.target.value)}>
          {trackArtists.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </Field>
      <label className="flex items-center gap-3 text-sm sm:col-span-2">
        <input type="checkbox" className="check check-box" checked={explicit} onChange={(e) => setExplicit(e.target.checked)} />
        Explicit lyrics
      </label>
      <div className="sm:col-span-2">
        <ErrorNote message={action.error} />
      </div>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" variant="primary" busy={action.busy}>
          Add track
        </Button>
        {existing.length ? (
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  )
}

function ImportSymphonic({ data, onClose }: { data: CatalogData; onClose: (changed: boolean) => void }) {
  const { org, artists } = useWorkspace()
  const [plan, setPlan] = useState<ImportPlan | null>(null)
  const [fileName, setFileName] = useState('')
  const [progress, setProgress] = useState('')
  const [summary, setSummary] = useState<string | null>(null)
  const action = useAction()

  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    setFileName(file.name)
    setPlan(null)
    setSummary(null)
    action.setError(null)
    try {
      const records = readSymphonicEarnings(await file.text())
      setPlan(planSymphonicImport(records, data, artists))
    } catch (err) {
      action.setError(friendlyError(err))
    }
  }

  async function run() {
    if (!plan) return
    const done = await action.run(async () => {
      const result = await runSymphonicImport(plan, { orgId: org.id, data, artists }, setProgress)
      setSummary(
        `Added ${result.releases} release${result.releases === 1 ? '' : 's'}, ${result.tracks} track${
          result.tracks === 1 ? '' : 's'
        } and ${result.artists} artist${result.artists === 1 ? '' : 's'}.`,
      )
    })
    setProgress('')
    if (!done) setSummary(null)
  }

  const nothingNew = plan && plan.newReleases === 0 && plan.newTracks === 0 && plan.newArtists.length === 0

  return (
    <div className="grid gap-4 rounded-xl border border-line bg-sunken p-4">
      <div>
        <h2 className="text-[0.9375rem]">Import from Symphonic</h2>
        <p className="mt-1 text-sm text-muted">
          In Symphonic, download your earnings report (View Royalties, then export), then choose the CSV here. Fyba OS adds
          each release, track, UPC, ISRC and artist it hasn&rsquo;t seen yet. Nothing is changed in Symphonic.
        </p>
      </div>
      {!summary ? (
        <label className="flex flex-wrap items-center gap-3 text-sm">
          <span className="btn btn-quiet cursor-pointer">Choose CSV file</span>
          <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void pick(e)} />
          <span className="truncate text-muted">{fileName || 'No file chosen'}</span>
        </label>
      ) : null}

      {plan && !summary ? (
        <div className="grid gap-2 text-sm">
          <p>
            Found {plan.releases.length} release{plan.releases.length === 1 ? '' : 's'}.{' '}
            {nothingNew
              ? 'Everything in this file is already in your catalog.'
              : `This adds ${plan.newReleases} release${plan.newReleases === 1 ? '' : 's'} and ${plan.newTracks} track${
                  plan.newTracks === 1 ? '' : 's'
                }${plan.newArtists.length ? `, and ${plan.newArtists.length} new artist${plan.newArtists.length === 1 ? '' : 's'}` : ''}.`}
          </p>
          {plan.newArtists.length ? (
            <p className="text-muted">
              New artists: {plan.newArtists.map((a) => (a.isLabelBrand ? `${a.name} (label brand)` : a.name)).join(', ')}.
            </p>
          ) : null}
          <p className="text-muted">Releases come in as Live with no release date. Add dates later from each release.</p>
        </div>
      ) : null}

      {progress ? (
        <p role="status" className="text-sm text-muted">
          {progress}…
        </p>
      ) : null}
      {summary ? (
        <p role="status" className="text-sm text-ok">
          {summary}
        </p>
      ) : null}
      <ErrorNote message={action.error} />

      <div className="flex flex-wrap gap-2">
        {plan && !summary && !nothingNew ? (
          <Button variant="primary" onClick={() => void run()} busy={action.busy}>
            Import {plan.newReleases} release{plan.newReleases === 1 ? '' : 's'}
          </Button>
        ) : null}
        <Button variant={summary ? 'primary' : 'ghost'} onClick={() => onClose(Boolean(summary))} disabled={action.busy}>
          {summary ? 'Done' : 'Cancel'}
        </Button>
      </div>
    </div>
  )
}

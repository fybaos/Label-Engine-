import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Copy, ExternalLink, MessageCircle } from 'lucide-react'
import { BackLink, Button, Dot, Empty, ErrorNote, Field, Loading, Note, SectionTitle, type DotTone } from '../components/ui'
import { artworkPublicUrl, squareJpeg } from '../lib/artwork'
import { releaseTracks, type CatalogData, type Release } from '../lib/catalog'
import { useAction, useLoad } from '../lib/hooks'
import {
  canPitch,
  countryName,
  draftDescription,
  findLinks,
  GENRE_SUGGESTIONS,
  INSTRUMENT_SUGGESTIONS,
  linkStats,
  MOOD_SUGGESTIONS,
  pitchSheet,
  pitchWindow,
  stepDate,
  stepsFor,
  STYLE_SUGGESTIONS,
  type LinkEvent,
  type LaunchStepKey,
} from '../lib/launch'
import { PLATFORM_LABELS, PLATFORM_ORDER, platformFromUrl, platformLabel, type Platform } from '../lib/platforms'
import { managesArtist } from '../lib/roles'
import { isValidSlug, slugify, smartLinkUrl } from '../lib/smartlink'
import { formatDay } from '../lib/studio'
import { db, ok, rows, value } from '../lib/supabase'
import { daysBetween, dayKey, deviceTimeZone } from '../lib/time'
import { FanEmail } from './FanEmail'
import { useWorkspace } from '../workspace'

interface ReleaseLink {
  id: string
  platform: Platform
  url: string
  label: string | null
  position: number
}

interface Pitch {
  id: string
  recording_id: string | null
  status: 'draft' | 'submitted' | 'skipped'
  genres: string[]
  moods: string[]
  styles: string[]
  instruments: string[]
  language: string | null
  hometown: string | null
  description: string | null
  notes: string | null
  submitted_on: string | null
}

interface Fan {
  id: string
  email: string
  name: string | null
  country: string | null
  consented_at: string
  unsubscribed_at: string | null
}

interface LaunchData {
  links: ReleaseLink[]
  pitch: Pitch | null
  steps: { step: LaunchStepKey; task_id: string | null }[]
  tasks: Map<string, { status: string }>
  events: LinkEvent[]
  fans: Fan[]
}

function useLaunchData(releaseId: string) {
  return useLoad<LaunchData>(async () => {
    const client = db()
    const [links, pitch, steps, events, fans] = await Promise.all([
      client.from('release_links').select('id, platform, url, label, position').eq('release_id', releaseId).order('position'),
      client
        .from('pitches')
        .select('id, recording_id, status, genres, moods, styles, instruments, language, hometown, description, notes, submitted_on')
        .eq('release_id', releaseId)
        .maybeSingle(),
      client.from('launch_steps').select('step, task_id').eq('release_id', releaseId),
      client
        .from('link_events')
        .select('kind, platform, country, visitor, created_at')
        .eq('release_id', releaseId)
        .order('created_at', { ascending: false })
        .limit(5000),
      client
        .from('fans')
        .select('id, email, name, country, consented_at, unsubscribed_at')
        .eq('source_release_id', releaseId)
        .order('consented_at', { ascending: false })
        .limit(2000),
    ])
    const stepRows = rows<{ step: LaunchStepKey; task_id: string | null }>(steps)
    const ids = stepRows.flatMap((s) => (s.task_id ? [s.task_id] : []))
    const tasks = ids.length ? rows<{ id: string; status: string }>(await client.from('tasks').select('id, status').in('id', ids)) : []
    return {
      links: rows(links),
      pitch: value<Pitch | null>(pitch),
      steps: stepRows,
      tasks: new Map(tasks.map((t) => [t.id, t])),
      events: rows(events),
      fans: rows(fans),
    }
  }, releaseId)
}

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="mt-10">
      <SectionTitle title={title} action={aside} />
      <div className="mt-2">{children}</div>
    </section>
  )
}

export function LaunchPage({ release, data, reload }: { release: Release; data: CatalogData; reload: () => void }) {
  const { me, myLinks, artistById } = useWorkspace()
  const launch = useLaunchData(release.id)
  const canManage = managesArtist(me.role, release.artist_id, myLinks)
  const artist = artistById.get(release.artist_id)?.name ?? 'the artist'
  const today = dayKey(new Date(), deviceTimeZone())
  const refresh = () => {
    reload()
    launch.reload()
  }

  return (
    <div>
      <BackLink href={`#/catalog/${release.id}`}>{release.title}</BackLink>
      <header className="mb-2">
        <h1 className="text-[1.75rem] leading-tight md:text-[2rem]">Launch “{release.title}”</h1>
        <ReleaseWhen release={release} today={today} canManage={canManage} onSaved={refresh} />
      </header>
      {!launch.data ? (
        launch.error ? (
          <ErrorNote message={launch.error} />
        ) : (
          <Loading label="Loading the launch" />
        )
      ) : (
        <>
          <PlanSection release={release} launch={launch.data} today={today} canManage={canManage} onChanged={refresh} />
          {canPitch(release.release_type) ? (
            <PitchSection release={release} data={data} pitch={launch.data.pitch} artist={artist} today={today} canManage={canManage} onChanged={refresh} />
          ) : null}
          <SmartLinkSection release={release} links={launch.data.links} artist={artist} today={today} canManage={canManage} onChanged={refresh} />
          <Section title="Clips">
            <p className="text-muted">
              Make a short video of the hook with the artwork and lyrics for Reels, TikTok, Shorts and WhatsApp status.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <a className="btn btn-quiet" href={`#/catalog/${release.id}/clip`}>
                Make a clip
              </a>
              <a className="btn btn-quiet" href="#/memes">
                Make a meme
              </a>
            </div>
          </Section>
          <NumbersSection release={release} launch={launch.data} today={today} />
          {canManage && release.link_slug ? (
            <FanEmail
              release={release}
              artist={artist}
              countries={[...new Set(launch.data.fans.flatMap((f) => (f.country ? [f.country] : [])))].sort()}
            />
          ) : null}
        </>
      )}
    </div>
  )
}

function ReleaseWhen({ release, today, canManage, onSaved }: { release: Release; today: string; canManage: boolean; onSaved: () => void }) {
  const action = useAction()
  const [date, setDate] = useState('')
  if (release.release_date) {
    const days = daysBetween(today, release.release_date)
    return (
      <p className="mt-1 text-muted">
        {days > 0
          ? `Out ${formatDay(release.release_date, true)}, in ${days} day${days === 1 ? '' : 's'}.`
          : days === 0
            ? 'Out today.'
            : `Out since ${formatDay(release.release_date, true)}.`}
      </p>
    )
  }
  if (!canManage) return <p className="mt-1 text-muted">No release date yet. The plan is timed from it.</p>
  return (
    <form
      className="mt-3 flex flex-wrap items-end gap-2"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!date) return action.setError('Pick the release date.')
        const saved = await action.run(async () => ok(await db().from('releases').update({ release_date: date }).eq('id', release.id)))
        if (saved) onSaved()
      }}
    >
      <Field label="Release date" hint="Everything in the launch plan is timed from it.">
        <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Button type="submit" variant="primary" busy={action.busy}>
        Set date
      </Button>
      <ErrorNote message={action.error} />
    </form>
  )
}

// -----------------------------------------------------------------------------
// The plan
// -----------------------------------------------------------------------------
function PlanSection({
  release,
  launch,
  today,
  canManage,
  onChanged,
}: {
  release: Release
  launch: LaunchData
  today: string
  canManage: boolean
  onChanged: () => void
}) {
  const action = useAction()
  const [message, setMessage] = useState<string | null>(null)
  const planned = new Map(launch.steps.map((s) => [s.step, s]))
  const steps = stepsFor(release.release_type)
  const done = steps.filter((s) => {
    const taskId = planned.get(s.key)?.task_id
    return taskId ? launch.tasks.get(taskId)?.status === 'done' : false
  }).length

  async function plan() {
    setMessage(null)
    let changed = 0
    const saved = await action.run(async () => {
      changed = value<number>(await db().rpc('plan_launch', { p_release: release.id }))
    })
    if (saved) {
      setMessage(
        planned.size === 0
          ? `${changed} steps are on Today, each on its own date.`
          : changed
            ? `${changed} step${changed === 1 ? '' : 's'} moved to match the release date.`
            : 'Everything on Today already matches the release date.',
      )
      onChanged()
    }
  }

  return (
    <Section title="Plan" aside={planned.size ? <span className="text-sm text-muted">{done} of {steps.length} done</span> : null}>
      {!release.release_date ? (
        <p className="text-muted">Set the release date and the plan lays itself out from it.</p>
      ) : (
        <>
          <ol className="rows">
            {steps.map((step) => {
              const date = stepDate(release.release_date as string, step.offset)
              const taskId = planned.get(step.key)?.task_id
              const status = taskId ? launch.tasks.get(taskId)?.status : undefined
              const isDone = status === 'done'
              const away = daysBetween(today, date)
              const tone: DotTone = isDone ? 'green' : away < 0 ? 'red' : away <= 2 ? 'amber' : 'none'
              return (
                <li key={step.key} className="flex items-center gap-3 py-2.5">
                  <Dot tone={tone} />
                  <span className={`min-w-0 flex-1 ${isDone ? 'text-muted line-through' : 'font-medium'}`}>{step.title}</span>
                  <span className="text-sm tabular-nums text-muted">
                    {formatDay(date)}
                    <span className="hidden sm:inline">
                      {isDone ? '' : away === 0 ? ', today' : away > 0 ? `, in ${away}d` : `, ${-away}d ago`}
                    </span>
                  </span>
                </li>
              )
            })}
          </ol>
          {canManage ? (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button variant={planned.size ? 'quiet' : 'primary'} busy={action.busy} onClick={() => void plan()}>
                {planned.size ? 'Update dates on Today' : 'Put the plan on Today'}
              </Button>
              <p className="text-sm text-muted">
                {planned.size ? 'Tick steps off on Today. Moved the release date? Update the dates.' : 'Each step becomes a task on its date.'}
              </p>
            </div>
          ) : null}
          {message ? <Note>{message}</Note> : null}
          <ErrorNote message={action.error} />
        </>
      )}
    </Section>
  )
}

// -----------------------------------------------------------------------------
// The Spotify pitch
// -----------------------------------------------------------------------------
function ChipPicker({
  label,
  value,
  onChange,
  suggestions,
  max,
  disabled,
}: {
  label: string
  value: string[]
  onChange: (next: string[]) => void
  suggestions: string[]
  max: number
  disabled: boolean
}) {
  const [custom, setCustom] = useState('')
  const options = [...new Set([...value, ...suggestions])]
  const full = value.length >= max
  return (
    <fieldset className="grid gap-2" disabled={disabled}>
      <legend className="field-label mb-1">
        {label} <span className="font-normal text-faint">(up to {max})</span>
      </legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => {
          const on = value.includes(option)
          return (
            <button
              key={option}
              type="button"
              className="chip"
              aria-pressed={on}
              disabled={!on && full}
              onClick={() => onChange(on ? value.filter((v) => v !== option) : [...value, option])}
            >
              {option}
            </button>
          )
        })}
        {!full && !disabled ? (
          <input
            className="input input-sm w-36"
            value={custom}
            placeholder="Add your own"
            aria-label={`Add a ${label.toLowerCase()}`}
            maxLength={40}
            onChange={(e) => setCustom(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                const text = custom.trim()
                if (text && !value.includes(text)) onChange([...value, text])
                setCustom('')
              }
            }}
          />
        ) : null}
      </div>
    </fieldset>
  )
}

function PitchSection({
  release,
  data,
  pitch,
  artist,
  today,
  canManage,
  onChanged,
}: {
  release: Release
  data: CatalogData
  pitch: Pitch | null
  artist: string
  today: string
  canManage: boolean
  onChanged: () => void
}) {
  const { org } = useWorkspace()
  const action = useAction()
  const [copied, setCopied] = useState(false)
  const [saved, setSaved] = useState(false)
  const tracks = releaseTracks(release, data).filter((t) => t.recording)
  const [recordingId, setRecordingId] = useState(pitch?.recording_id ?? tracks[0]?.recording?.id ?? '')
  const [genres, setGenres] = useState<string[]>(pitch?.genres ?? [])
  const [moods, setMoods] = useState<string[]>(pitch?.moods ?? [])
  const [styles, setStyles] = useState<string[]>(pitch?.styles ?? [])
  const [instruments, setInstruments] = useState<string[]>(pitch?.instruments ?? [])
  const [language, setLanguage] = useState(pitch?.language ?? 'English')
  const [hometown, setHometown] = useState(pitch?.hometown ?? '')
  const [notes, setNotes] = useState(pitch?.notes ?? '')
  const [description, setDescription] = useState(pitch?.description ?? '')
  const timing = pitchWindow(release.release_date, today)
  const song = tracks.find((t) => t.recording?.id === recordingId)?.recording?.title ?? release.title
  const status = pitch?.status ?? 'draft'

  const fields = () => ({
    recording_id: recordingId || null,
    genres,
    moods,
    styles,
    instruments,
    language: language.trim() || null,
    hometown: hometown.trim() || null,
    description: description.trim() || null,
    notes: notes.trim() || null,
  })

  async function save(nextStatus?: Pitch['status']) {
    setSaved(false)
    const done = await action.run(async () => {
      const body = nextStatus ? { ...fields(), status: nextStatus } : fields()
      if (pitch) ok(await db().from('pitches').update(body).eq('id', pitch.id))
      else ok(await db().from('pitches').insert({ ...body, org_id: org.id, release_id: release.id, platform: 'spotify' }))
    })
    if (done) {
      setSaved(true)
      onChanged()
    }
  }

  function copySheet() {
    const text = pitchSheet({ ...fields(), song, artist, releaseDate: release.release_date })
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    })
  }

  return (
    <Section title="Spotify pitch">
      <p className={timing.state === 'closed' && status !== 'submitted' ? 'text-danger' : 'text-muted'}>
        {status === 'submitted' && pitch?.submitted_on
          ? `Pitched ${formatDay(pitch.submitted_on, true)}. Followers also get it on Release Radar.`
          : status === 'skipped'
            ? 'Not pitching this one.'
            : timing.state === 'no-date'
              ? 'Set the release date to see the deadline. Spotify needs the pitch at least 7 days before release.'
              : timing.state === 'open'
                ? `Last day to pitch: ${formatDay(timing.deadline, true)}, ${timing.daysLeft === 0 ? 'today' : `${timing.daysLeft} day${timing.daysLeft === 1 ? '' : 's'} left`}. Paste it into Spotify for Artists under Upcoming, once Symphonic has delivered the release.`
                : `The window closed on ${formatDay(timing.deadline, true)}. Spotify only takes pitches at least 7 days before release.`}
      </p>

      <form
        className="mt-5 grid gap-5"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          void save()
        }}
      >
        <fieldset className="grid gap-5" disabled={!canManage}>
          {tracks.length > 1 ? (
            <Field label="Song to pitch" hint="Spotify takes one song per release.">
              <select className="input" value={recordingId} onChange={(e) => setRecordingId(e.target.value)}>
                {tracks.map(({ recording }) =>
                  recording ? (
                    <option key={recording.id} value={recording.id}>
                      {recording.title}
                      {recording.version ? ` (${recording.version})` : ''}
                    </option>
                  ) : null,
                )}
              </select>
            </Field>
          ) : null}
          <ChipPicker label="Genres" value={genres} onChange={setGenres} suggestions={GENRE_SUGGESTIONS} max={3} disabled={!canManage} />
          <ChipPicker label="Styles" value={styles} onChange={setStyles} suggestions={STYLE_SUGGESTIONS} max={3} disabled={!canManage} />
          <ChipPicker label="Moods" value={moods} onChange={setMoods} suggestions={MOOD_SUGGESTIONS} max={3} disabled={!canManage} />
          <ChipPicker
            label="Instruments"
            value={instruments}
            onChange={setInstruments}
            suggestions={INSTRUMENT_SUGGESTIONS}
            max={8}
            disabled={!canManage}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Language">
              <input className="input" value={language} onChange={(e) => setLanguage(e.target.value)} maxLength={40} />
            </Field>
            <Field label="Hometown" hint="Where the artist is from. Spotify uses it for local playlists.">
              <input className="input" value={hometown} onChange={(e) => setHometown(e.target.value)} maxLength={80} placeholder="Kingston, Jamaica" />
            </Field>
          </div>
          <Field label="The story (for you)" hint="What it's about, who it's for, any press, playlists or numbers. Used to draft the description.">
            <textarea className="input min-h-20" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
          </Field>
          <Field label="Description for Spotify" hint={`${description.length} of 500 characters. Write it like you'd tell an editor, in your own words.`}>
            <textarea className="input min-h-28" value={description} onChange={(e) => setDescription(e.target.value.slice(0, 500))} maxLength={500} />
          </Field>
        </fieldset>
        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="ghost"
              onClick={() =>
                setDescription(
                  draftDescription({ title: song, artist, type: release.release_type, genres, moods, hometown: hometown.trim() || null, story: notes }),
                )
              }
            >
              Draft it from the above
            </Button>
            <Button type="submit" variant="primary" busy={action.busy}>
              Save pitch
            </Button>
            <Button variant="quiet" onClick={copySheet}>
              <Copy size={16} aria-hidden="true" /> {copied ? 'Copied' : 'Copy for Spotify for Artists'}
            </Button>
            {status !== 'submitted' && timing.state !== 'closed' ? (
              <Button variant="quiet" busy={action.busy} onClick={() => void save('submitted')}>
                Mark as pitched today
              </Button>
            ) : null}
            {status === 'submitted' ? (
              <Button variant="ghost" busy={action.busy} onClick={() => void save('draft')}>
                Undo pitched
              </Button>
            ) : status !== 'skipped' ? (
              <Button variant="ghost" busy={action.busy} onClick={() => void save('skipped')}>
                Don’t pitch this one
              </Button>
            ) : null}
          </div>
        ) : null}
        {saved && !action.error ? <Note>Saved.</Note> : null}
        <ErrorNote message={action.error} />
      </form>
    </Section>
  )
}

// -----------------------------------------------------------------------------
// The smart link
// -----------------------------------------------------------------------------
function SmartLinkSection({
  release,
  links,
  artist,
  today,
  canManage,
  onChanged,
}: {
  release: Release
  links: ReleaseLink[]
  artist: string
  today: string
  canManage: boolean
  onChanged: () => void
}) {
  const action = useAction()
  const [slug, setSlug] = useState(release.link_slug ?? slugify(`${artist} ${release.title}`))
  const [note, setNote] = useState(release.link_note ?? '')
  const [copied, setCopied] = useState(false)
  const [artworkBusy, setArtworkBusy] = useState<string | null>(null)
  const [artworkNote, setArtworkNote] = useState<string | null>(null)
  const url = release.link_slug ? smartLinkUrl(release.link_slug, window.location.origin) : null
  const released = !!release.release_date && release.release_date <= today
  const artwork = artworkPublicUrl(release.artwork_small_path ?? release.artwork_path)

  async function saveAddress(event: FormEvent) {
    event.preventDefault()
    const clean = slug.trim().toLowerCase()
    if (!isValidSlug(clean)) return action.setError('Use 3 to 63 lower-case letters, numbers and dashes, like chronic-law-gyal-dem-sugar.')
    const done = await action.run(async () =>
      ok(await db().from('releases').update({ link_slug: clean, link_note: note.trim() || null }).eq('id', release.id)),
    )
    if (done) onChanged()
  }

  async function setLive(live: boolean) {
    const done = await action.run(async () => ok(await db().from('releases').update({ link_live: live }).eq('id', release.id)))
    if (done) onChanged()
  }

  async function uploadArtwork(file: File) {
    setArtworkNote(null)
    const done = await action.run(async () => {
      setArtworkBusy('Resizing…')
      const big = await squareJpeg(file, 1200)
      const small = await squareJpeg(file, 600, 0.82)
      setArtworkBusy('Uploading…')
      const name = crypto.randomUUID()
      const paths = [`${release.id}/${name}.jpg`, `${release.id}/${name}-600.jpg`] as const
      const bucket = db().storage.from('artwork')
      const first = await bucket.upload(paths[0], big.blob, { contentType: 'image/jpeg', cacheControl: '31536000' })
      if (first.error) throw first.error
      const second = await bucket.upload(paths[1], small.blob, { contentType: 'image/jpeg', cacheControl: '31536000' })
      if (second.error) throw second.error
      ok(await db().from('releases').update({ artwork_path: paths[0], artwork_small_path: paths[1] }).eq('id', release.id))
      const old = [release.artwork_path, release.artwork_small_path].filter((p): p is string => !!p)
      if (old.length) await bucket.remove(old)
      setArtworkNote(
        big.source < 1400
          ? `Saved. That image is ${big.source} px: fine here, but Symphonic and Spotify need 3000 x 3000 for the release itself.`
          : 'Artwork saved.',
      )
    })
    setArtworkBusy(null)
    if (done) onChanged()
  }

  function copyLink() {
    if (!url) return
    void navigator.clipboard?.writeText(url).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    })
  }

  return (
    <Section title="Smart link">
      <p className="max-w-[62ch] text-muted">
        One link for bios, stories and WhatsApp status.{' '}
        {released ? 'It lists every platform you add below.' : 'Before release it shows the artwork, the date and an email sign-up; on the day it switches to the platforms.'}{' '}
        Views, clicks and sign-ups are counted by country.
      </p>

      <div className="mt-5 flex flex-wrap items-start gap-5">
        <div className="w-32 flex-none">
          {artwork ? (
            <img src={artwork} alt={`Artwork for ${release.title}`} className="aspect-square w-32 rounded-lg object-cover" />
          ) : (
            <div className="grid aspect-square w-32 place-content-center rounded-lg bg-sunken p-3 text-center text-sm text-muted">No artwork yet</div>
          )}
          {canManage ? (
            <label className="btn btn-quiet mt-2 w-full cursor-pointer justify-center text-sm">
              {artworkBusy ?? (artwork ? 'Replace' : 'Upload artwork')}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                disabled={!!artworkBusy}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) void uploadArtwork(file)
                }}
              />
            </label>
          ) : null}
        </div>

        <form onSubmit={saveAddress} className="grid min-w-0 flex-1 gap-4">
          <fieldset className="grid gap-4" disabled={!canManage}>
            <Field label="Address" hint={`${window.location.host}/l/${slug || '…'}`}>
              <input
                className="input"
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
                maxLength={63}
                autoCapitalize="off"
                spellCheck={false}
              />
            </Field>
            <Field label="Line under the title (optional)">
              <input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={280} placeholder="Out now everywhere" />
            </Field>
          </fieldset>
          {canManage ? (
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="quiet" busy={action.busy}>
                Save address
              </Button>
              {release.link_slug ? (
                release.link_live ? (
                  <Button variant="ghost" busy={action.busy} onClick={() => void setLive(false)}>
                    Take it down
                  </Button>
                ) : (
                  <Button variant="primary" busy={action.busy} onClick={() => void setLive(true)}>
                    Put it live
                  </Button>
                )
              ) : null}
            </div>
          ) : null}
        </form>
      </div>

      {url ? (
        <div className="mt-5">
          <p className="flex items-center gap-2 text-sm">
            <Dot tone={release.link_live ? 'green' : 'none'} />
            {release.link_live ? 'Live' : 'Not live: visitors see “This link isn’t live”'}
          </p>
          <p className="mt-2 truncate rounded-lg bg-sunken px-3 py-2 font-mono text-sm">{url}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="quiet" onClick={copyLink}>
              <Copy size={16} aria-hidden="true" /> {copied ? 'Copied' : 'Copy link'}
            </Button>
            <a className="btn btn-quiet" href={url} target="_blank" rel="noreferrer">
              <ExternalLink size={16} aria-hidden="true" /> Open it
            </a>
            <a className="btn btn-quiet" href={`https://wa.me/?text=${encodeURIComponent(url)}`} target="_blank" rel="noreferrer">
              <MessageCircle size={16} aria-hidden="true" /> Share on WhatsApp
            </a>
          </div>
        </div>
      ) : null}

      {artworkNote ? <Note>{artworkNote}</Note> : null}
      <PlatformLinks release={release} links={links} canManage={canManage} onChanged={onChanged} />
      <ErrorNote message={action.error} />
    </Section>
  )
}

function PlatformLinks({ release, links, canManage, onChanged }: { release: Release; links: ReleaseLink[]; canManage: boolean; onChanged: () => void }) {
  const { org } = useWorkspace()
  const action = useAction()
  const [url, setUrl] = useState('')
  const [platform, setPlatform] = useState<Platform | ''>('')
  const [found, setFound] = useState<string | null>(null)
  const sorted = [...links].sort((a, b) => a.position - b.position)
  const guessed = url ? platformFromUrl(url) : null
  const chosen = (platform || guessed || '') as Platform | ''

  async function add(event: FormEvent) {
    event.preventDefault()
    const clean = url.trim()
    if (!/^https:\/\/\S+$/.test(clean)) return action.setError('Paste the full link, starting with https://')
    if (!chosen) return action.setError('Pick which platform this link is for.')
    const done = await action.run(async () =>
      ok(
        await db()
          .from('release_links')
          .insert({ org_id: org.id, release_id: release.id, platform: chosen, url: clean, position: PLATFORM_ORDER.indexOf(chosen) }),
      ),
    )
    if (done) {
      setUrl('')
      setPlatform('')
      onChanged()
    }
  }

  async function remove(id: string) {
    const done = await action.run(async () => ok(await db().from('release_links').delete().eq('id', id)))
    if (done) onChanged()
  }

  async function findRest() {
    setFound(null)
    const source = sorted.find((l) => l.platform === 'spotify' || l.platform === 'apple_music') ?? sorted[0]
    if (!source) return
    let added = 0
    const done = await action.run(async () => {
      const have = new Set(sorted.map((l) => l.platform))
      const fresh = (await findLinks(source.url)).filter((l) => !have.has(l.platform))
      if (fresh.length) {
        ok(
          await db()
            .from('release_links')
            .insert(fresh.map((l) => ({ org_id: org.id, release_id: release.id, platform: l.platform, url: l.url, position: PLATFORM_ORDER.indexOf(l.platform) }))),
        )
      }
      added = fresh.length
    })
    if (done) {
      setFound(added ? `Added ${added} more platform${added === 1 ? '' : 's'}. Links found with Odesli.` : 'Odesli found nothing new. Paste any missing links yourself.')
      onChanged()
    }
  }

  return (
    <div className="mt-8">
      <h3 className="text-[0.9375rem] font-semibold">Where to listen</h3>
      {sorted.length ? (
        <ul className="rows mt-1">
          {sorted.map((link) => (
            <li key={link.id} className="flex items-center gap-3 py-2.5">
              <span className="w-32 flex-none font-medium">{platformLabel(link.platform, link.label)}</span>
              <a className="min-w-0 flex-1 truncate text-sm text-muted underline-offset-2 hover:underline" href={link.url} target="_blank" rel="noreferrer">
                {link.url.replace(/^https:\/\//, '')}
              </a>
              {canManage ? (
                <Button variant="ghost" onClick={() => void remove(link.id)} disabled={action.busy}>
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-sm text-muted">
          No platforms yet. Before release, add pre-save links if Symphonic gives you them; on release day, paste the Spotify link and find the rest.
        </p>
      )}
      {canManage ? (
        <form onSubmit={add} className="mt-4 grid gap-3 sm:grid-cols-[1fr_11rem_auto] sm:items-end">
          <Field label="Paste a link">
            <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://open.spotify.com/track/…" inputMode="url" />
          </Field>
          <Field label="Platform">
            <select className="input" value={chosen} onChange={(e) => setPlatform(e.target.value as Platform)}>
              <option value="">Pick one</option>
              {PLATFORM_ORDER.map((p) => (
                <option key={p} value={p}>
                  {PLATFORM_LABELS[p]}
                </option>
              ))}
            </select>
          </Field>
          <Button type="submit" variant="quiet" busy={action.busy}>
            Add
          </Button>
        </form>
      ) : null}
      {canManage && sorted.length && release.release_date && release.release_date <= dayKey(new Date(), deviceTimeZone()) ? (
        <div className="mt-3">
          <Button variant="ghost" busy={action.busy} onClick={() => void findRest()}>
            Find the other platforms
          </Button>
        </div>
      ) : null}
      {found ? <Note>{found}</Note> : null}
      <ErrorNote message={action.error} />
    </div>
  )
}

// -----------------------------------------------------------------------------
// Numbers
// -----------------------------------------------------------------------------
function Figure({ label, value: figure, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="rounded-xl bg-sunken px-4 py-3">
      <p className="text-sm text-muted">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{figure}</p>
      {detail ? <p className="text-xs text-muted">{detail}</p> : null}
    </div>
  )
}

function NumbersSection({ release, launch, today }: { release: Release; launch: LaunchData; today: string }) {
  const stats = useMemo(() => linkStats(launch.events, today), [launch.events, today])
  const week = stats.daily.slice(-7).reduce((a, b) => a + b, 0)
  const before = stats.daily.slice(0, 7).reduce((a, b) => a + b, 0)

  function downloadFans() {
    const header = 'email,name,country,signed_up,unsubscribed'
    const lines = launch.fans.map((f) =>
      [f.email, f.name ?? '', f.country ?? '', f.consented_at.slice(0, 10), f.unsubscribed_at ? f.unsubscribed_at.slice(0, 10) : '']
        .map((v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v))
        .join(','),
    )
    const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${release.link_slug ?? 'fans'}-fans.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  if (!release.link_slug) return null
  return (
    <Section title="Numbers">
      {launch.events.length === 0 ? (
        <Empty title="No visits yet">Put the link live and share it in your bio, stories and WhatsApp status. Visits show up here within a minute.</Empty>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Figure label="Views" value={String(stats.views)} detail={`${week} in the last 7 days${before ? `, ${before} the week before` : ''}`} />
            <Figure label="People" value={String(stats.visitors)} />
            <Figure label="Clicks out" value={String(stats.clicks)} detail={stats.views ? `${Math.round(stats.clickRate * 100)}% of views` : undefined} />
            <Figure label="Sign-ups" value={String(stats.signups)} />
          </div>
          <div className="mt-6 grid gap-8 sm:grid-cols-2">
            <div>
              <h3 className="text-[0.9375rem] font-semibold">Where they clicked</h3>
              {stats.platforms.length ? (
                <ul className="rows mt-1">
                  {stats.platforms.map((p) => (
                    <li key={p.platform} className="flex justify-between py-2 text-[0.9375rem]">
                      <span>{platformLabel(p.platform)}</span>
                      <span className="tabular-nums">{p.clicks}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-muted">No clicks out yet.</p>
              )}
            </div>
            <div>
              <h3 className="text-[0.9375rem] font-semibold">Where they are</h3>
              {stats.countries.length ? (
                <ul className="rows mt-1">
                  {stats.countries.slice(0, 8).map((c) => (
                    <li key={c.country} className="flex justify-between gap-3 py-2 text-[0.9375rem]">
                      <span className="truncate">{countryName(c.country)}</span>
                      <span className="whitespace-nowrap text-sm tabular-nums text-muted">
                        {c.views} view{c.views === 1 ? '' : 's'}, {c.clicks} click{c.clicks === 1 ? '' : 's'}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-muted">No countries yet.</p>
              )}
            </div>
          </div>
        </>
      )}
      {launch.fans.length ? (
        <div className="mt-8">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-[0.9375rem] font-semibold">
              Fans who signed up here <span className="font-normal tabular-nums text-faint">{launch.fans.length}</span>
            </h3>
            <Button variant="ghost" onClick={downloadFans}>
              Download CSV
            </Button>
          </div>
          <ul className="rows mt-1">
            {launch.fans.slice(0, 12).map((fan) => (
              <li key={fan.id} className="flex justify-between gap-3 py-2 text-[0.9375rem]">
                <span className={`truncate ${fan.unsubscribed_at ? 'text-faint line-through' : ''}`}>{fan.email}</span>
                <span className="whitespace-nowrap text-sm text-muted">
                  {fan.country ? `${countryName(fan.country)}, ` : ''}
                  {formatDay(fan.consented_at.slice(0, 10))}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-muted">Each fan agreed to get email about new music from this artist and can unsubscribe at any time.</p>
        </div>
      ) : null}
    </Section>
  )
}

// Phase 9, community: street-team missions with proof, points and a leaderboard.
import { useMemo, useState, type FormEvent } from 'react'
import { ArtistChip, Button, Dot, Empty, ErrorNote, Field, Loading, PageHeader, SectionTitle } from '../components/ui'
import { useAction, useLoad } from '../lib/hooks'
import { ENTRY_COLUMNS, MISSION_COLUMNS, type Mission, type MissionEntry } from '../lib/posting'
import { formatWhen } from '../lib/studio'
import { db, ok, rows } from '../lib/supabase'
import { deviceTimeZone } from '../lib/time'
import { useWorkspace } from '../workspace'
import { STARTER_MISSIONS } from '../lib/starters'

interface MissionsData {
  missions: Mission[]
  entries: MissionEntry[]
  board: { user_id: string; points: number; done: number }[]
}

export function MissionsScreen() {
  const { org, me } = useWorkspace()
  const data = useLoad<MissionsData>(async () => {
    const client = db()
    const [missions, entries, board] = await Promise.all([
      client.from('missions').select(MISSION_COLUMNS).eq('org_id', org.id).order('created_at', { ascending: false }),
      client.from('mission_entries').select(ENTRY_COLUMNS).eq('org_id', org.id).order('created_at'),
      client.rpc('mission_leaderboard', { p_org: org.id }),
    ])
    return { missions: rows<Mission>(missions), entries: rows<MissionEntry>(entries), board: rows(board) }
  }, org.id)
  if (!data.data) return data.error ? <ErrorNote message={data.error} /> : <Loading />
  const runs = me.role === 'label_admin' || me.role === 'artist_manager'
  const open = data.data.missions.filter((m) => m.open)
  const closed = data.data.missions.filter((m) => !m.open)

  return (
    <div>
      <PageHeader title="Missions" />
      {runs ? <NewMission reload={data.reload} /> : null}
      {open.length ? (
        <section className="mt-8">
          <SectionTitle title="Open" count={open.length} />
          <ul className="rows">
            {open.map((m) => (
              <MissionRow key={m.id} mission={m} entries={data.data!.entries.filter((e) => e.mission_id === m.id)} runs={runs} reload={data.reload} />
            ))}
          </ul>
        </section>
      ) : (
        <div className="mt-6">
          <Empty title="No open missions" />
          {runs && !data.data.missions.length ? <StarterMissions onDone={data.reload} /> : null}
        </div>
      )}
      <Leaderboard board={data.data.board} />
      {closed.length ? (
        <section className="mt-10">
          <SectionTitle title="Closed" count={closed.length} />
          <ul className="rows">
            {closed.map((m) => (
              <MissionRow key={m.id} mission={m} entries={data.data!.entries.filter((e) => e.mission_id === m.id)} runs={runs} reload={data.reload} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

function NewMission({ reload }: { reload: () => void }) {
  const { org, artists } = useWorkspace()
  const action = useAction()
  const [title, setTitle] = useState('')
  const [details, setDetails] = useState('')
  const [points, setPoints] = useState('10')
  const [artistId, setArtistId] = useState('')
  const [due, setDue] = useState('')

  async function add(event: FormEvent) {
    event.preventDefault()
    const n = Number(points)
    if (!title.trim()) return action.setError('Say what to do.')
    if (!Number.isInteger(n) || n < 1 || n > 1000) return action.setError('Points from 1 to 1000.')
    const done = await action.run(async () =>
      ok(
        await db()
          .from('missions')
          .insert({ org_id: org.id, title: title.trim(), details: details.trim() || null, points: n, artist_id: artistId || null, due_at: due ? new Date(due).toISOString() : null }),
      ),
    )
    if (done) {
      setTitle('')
      setDetails('')
      setDue('')
      reload()
    }
  }

  return (
    <form onSubmit={add} className="grid gap-3 sm:grid-cols-2">
      <Field label="Mission" className="sm:col-span-2">
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder="Request Hawt Of It on your local station" />
      </Field>
      <Field label="Details" className="sm:col-span-2">
        <textarea className="input min-h-16" value={details} onChange={(e) => setDetails(e.target.value)} maxLength={2000} />
      </Field>
      <Field label="Artist">
        <select className="input" value={artistId} onChange={(e) => setArtistId(e.target.value)}>
          <option value="">Any</option>
          {artists.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Points">
          <input className="input" inputMode="numeric" value={points} onChange={(e) => setPoints(e.target.value)} />
        </Field>
        <Field label="Due">
          <input className="input" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
        </Field>
      </div>
      <ErrorNote message={action.error} />
      <div className="sm:col-span-2">
        <Button type="submit" variant="primary" busy={action.busy}>
          Post mission
        </Button>
      </div>
    </form>
  )
}

function MissionRow({ mission, entries, runs, reload }: { mission: Mission; entries: MissionEntry[]; runs: boolean; reload: () => void }) {
  const { org, me, artistById, memberName } = useWorkspace()
  const action = useAction()
  const zone = useMemo(deviceTimeZone, [])
  const [proofUrl, setProofUrl] = useState('')
  const [proofNote, setProofNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const mine = entries.find((e) => e.user_id === me.id)
  const artist = mission.artist_id ? artistById.get(mission.artist_id) : undefined
  const waiting = entries.filter((e) => e.status === 'submitted' && e.user_id !== me.id)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (proofUrl && !/^https:\/\/\S+$/.test(proofUrl.trim())) return action.setError('The link should start with https://')
    if (!proofUrl.trim() && !proofNote.trim()) return action.setError('Add a link or a note.')
    const done = await action.run(async () =>
      ok(await db().from('mission_entries').insert({ org_id: org.id, mission_id: mission.id, proof_url: proofUrl.trim() || null, proof_note: proofNote.trim() || null })),
    )
    if (done) {
      setSubmitting(false)
      reload()
    }
  }
  async function decide(id: string, approve: boolean) {
    const done = await action.run(async () => {
      const r = await db().rpc('decide_mission_entry', { p_entry: id, p_approve: approve })
      if (r.error) throw r.error
    })
    if (done) reload()
  }
  async function close() {
    const done = await action.run(async () => ok(await db().from('missions').update({ open: !mission.open }).eq('id', mission.id)))
    if (done) reload()
  }

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="min-w-0 flex-1 font-medium">{mission.title}</span>
        <span className="text-sm tabular-nums text-muted">{mission.points} pts</span>
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm text-muted">
        {artist ? <ArtistChip artist={artist} /> : null}
        {mission.due_at ? <span>By {formatWhen(mission.due_at, zone)}</span> : null}
        {runs ? <span>{entries.length} in</span> : null}
      </div>
      {mission.details ? <p className="mt-1 whitespace-pre-wrap text-[0.9375rem]">{mission.details}</p> : null}

      {mine ? (
        <p className="mt-2 flex items-center gap-2 text-sm">
          <Dot tone={mine.status === 'approved' ? 'green' : mine.status === 'rejected' ? 'red' : 'none'} />
          {mine.status === 'approved' ? `Done, +${mine.points}` : mine.status === 'rejected' ? 'Not accepted' : 'Sent, waiting for a check'}
        </p>
      ) : mission.open && !runs ? (
        submitting ? (
          <form onSubmit={submit} className="mt-2 grid gap-2 rounded-xl bg-sunken p-3">
            <Field label="Link to proof">
              <input className="input" inputMode="url" value={proofUrl} onChange={(e) => setProofUrl(e.target.value)} placeholder="https://" maxLength={1000} />
            </Field>
            <Field label="Or a note">
              <input className="input" value={proofNote} onChange={(e) => setProofNote(e.target.value)} maxLength={1000} />
            </Field>
            <div className="flex gap-2">
              <Button type="submit" variant="primary" busy={action.busy}>
                Send
              </Button>
              <Button variant="ghost" onClick={() => setSubmitting(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <Button variant="quiet" className="mt-2" onClick={() => setSubmitting(true)}>
            I did it
          </Button>
        )
      ) : null}

      {runs && waiting.length ? (
        <ul className="mt-2 grid gap-1">
          {waiting.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-sunken px-3 py-2 text-sm">
              <span className="font-medium">{memberName(e.user_id)}</span>
              <span className="min-w-0 flex-1 truncate text-muted">
                {e.proof_url ? (
                  <a className="underline" href={e.proof_url} target="_blank" rel="noreferrer noopener nofollow">
                    {e.proof_url}
                  </a>
                ) : (
                  e.proof_note
                )}
              </span>
              <Button variant="quiet" busy={action.busy} onClick={() => void decide(e.id, true)}>
                Accept
              </Button>
              <Button variant="ghost" busy={action.busy} onClick={() => void decide(e.id, false)}>
                No
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {runs ? (
        <Button variant="ghost" className="mt-1" busy={action.busy} onClick={() => void close()}>
          {mission.open ? 'Close' : 'Reopen'}
        </Button>
      ) : null}
      <ErrorNote message={action.error} />
    </li>
  )
}

function Leaderboard({ board }: { board: MissionsData['board'] }) {
  const { memberName } = useWorkspace()
  if (!board.length) return null
  return (
    <section className="mt-10">
      <SectionTitle title="Leaderboard" />
      <ol className="rows">
        {board.slice(0, 10).map((row, i) => (
          <li key={row.user_id} className="flex items-center gap-4 py-2">
            <span className="w-6 text-sm tabular-nums text-muted">{i + 1}</span>
            <span className="min-w-0 flex-1 font-medium">{memberName(row.user_id)}</span>
            <span className="text-sm text-muted tabular-nums">{row.done} done</span>
            <span className="w-16 text-right font-semibold tabular-nums">{row.points}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

function StarterMissions({ onDone }: { onDone: () => void }) {
  const { org } = useWorkspace()
  const action = useAction()
  async function add() {
    const done = await action.run(async () =>
      ok(await db().from('missions').insert(STARTER_MISSIONS.map((m) => ({ org_id: org.id, title: m.title, details: m.details, points: m.points })))),
    )
    if (done) onDone()
  }
  return (
    <div className="mt-4 card p-5">
      <p className="font-semibold">Missions your street team can start on today</p>
      <ul className="mt-2 space-y-1 text-sm text-muted">
        {STARTER_MISSIONS.map((m) => (
          <li key={m.title}>
            {m.title} <span className="text-faint">· {m.points} points</span>
          </li>
        ))}
      </ul>
      <Button variant="primary" className="mt-4" busy={action.busy} onClick={() => void add()}>
        Add these missions
      </Button>
      <ErrorNote message={action.error} />
    </div>
  )
}

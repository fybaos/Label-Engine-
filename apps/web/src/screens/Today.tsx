import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { ArtistChip, Button, Empty, ErrorNote, Field, Loading, PageHeader, SectionTitle, type DotTone } from '../components/ui'
import { useAction, useLoad, useNow } from '../lib/hooks'
import { canDecide, canDeleteTask, canEditTask, canRunStudio } from '../lib/roles'
import { db, ok, rows } from '../lib/supabase'
import { describeDue, groupTasks, isOpen, PRIORITY_LABELS, STATUS_LABELS, summarize, type DueTone } from '../lib/tasks'
import { addDays, dayKey, deviceTimeZone, endOfDayISO, formatLongDate, startOfDayISO, timeAgo, zoneLabel } from '../lib/time'
import {
  APPROVAL_COLUMNS,
  TASK_COLUMNS,
  type Approval,
  type Task,
  type TaskPriority,
  type TaskStatus,
} from '../lib/types'
import { useWorkspace } from '../workspace'
import { StudioToday } from './StudioToday'
import { LABEL_SETUP_TASKS } from '../lib/starters'

const KIND_LABELS: Record<string, string> = {
  post_publish: 'Publish a post',
  send_email: 'Send an email',
  send_dm: 'Send a message',
  pay_out: 'Make a payment',
  sign_contract: 'Sign a contract',
  submit_registration: 'Submit a registration',
  pitch_playlist: 'Send a playlist pitch',
}

function kindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
}

const TONE_CLASS: Record<DueTone, string> = {
  overdue: 'text-danger',
  today: 'text-warn',
  upcoming: 'text-muted',
}

function greeting(now: Date, timeZone: string): string {
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', hourCycle: 'h23' }).format(now))
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

interface TodayData {
  open: Task[]
  doneToday: Task[]
  approvals: Approval[]
}

export function TodayScreen() {
  const { org, me, members, memberName, myLinks } = useWorkspace()
  const timeZone = useMemo(deviceTimeZone, [])
  const now = useNow()
  const [scope, setScope] = useState<'all' | 'mine'>('all')
  const [justDone, setJustDone] = useState<Set<string>>(new Set())

  const today = useLoad<TodayData>(async () => {
    const client = db()
    const [open, done, approvals] = await Promise.all([
      client
        .from('tasks')
        .select(TASK_COLUMNS)
        .eq('org_id', org.id)
        .in('status', ['open', 'in_progress', 'waiting'])
        .order('created_at')
        .limit(1000),
      client
        .from('tasks')
        .select(TASK_COLUMNS)
        .eq('org_id', org.id)
        .eq('status', 'done')
        .gte('completed_at', startOfDayISO(new Date(), timeZone))
        .order('completed_at', { ascending: false }),
      client.from('approvals').select(APPROVAL_COLUMNS).eq('org_id', org.id).eq('status', 'pending').order('created_at'),
    ])
    return { open: rows<Task>(open), doneToday: rows<Task>(done), approvals: rows<Approval>(approvals) }
  }, org.id)

  const visible = useMemo(() => {
    const open = today.data?.open ?? []
    if (scope === 'all') return open
    return open.filter((t) => t.assigned_to === me.id || (!t.assigned_to && t.created_by === me.id))
  }, [today.data, scope, me.id])

  const groups = useMemo(() => groupTasks(visible, now, timeZone), [visible, now, timeZone])
  const approvals = today.data?.approvals ?? []
  const toDecide = approvals.filter((a) => canDecide(me.role, a, myLinks))
  const waiting = approvals.filter((a) => !canDecide(me.role, a, myLinks) && a.requested_by === me.id)
  const myName = members.find((m) => m.user_id === me.id)?.name ?? ''
  const hasTeam = members.length > 1

  function markJustDone(id: string) {
    setJustDone((prev) => new Set(prev).add(id))
  }

  const sections: { key: keyof typeof groups; title: string; dot?: DotTone }[] = [
    { key: 'overdue', title: 'Overdue', dot: 'red' },
    { key: 'today', title: 'Today', dot: 'amber' },
    { key: 'upcoming', title: 'Coming up', dot: 'none' },
    { key: 'someday', title: 'No date' },
  ]

  return (
    <div>
      <PageHeader title={formatLongDate(now, timeZone)}>
        {greeting(now, timeZone)}
        {myName ? `, ${myName.split(' ')[0]}` : ''}. {today.data ? summarize(groups) : ''}
      </PageHeader>

      {toDecide.length > 0 && (
        <section className="mb-8">
          <SectionTitle title="Needs your decision" count={toDecide.length} />
          <ul className="rows">
            {toDecide.map((approval) => (
              <ApprovalRow key={approval.id} approval={approval} canDecideIt onDecided={today.reload} />
            ))}
          </ul>
        </section>
      )}

      {canRunStudio(me.role) ? <StudioToday now={now} timeZone={timeZone} /> : null}

      <QuickAdd timeZone={timeZone} onAdded={today.reload} />

      {hasTeam && (
        <div className="mt-6 flex items-center justify-between gap-3">
          <div className="seg" role="group" aria-label="Show tasks">
            <button type="button" aria-pressed={scope === 'all'} onClick={() => setScope('all')}>
              Everything
            </button>
            <button type="button" aria-pressed={scope === 'mine'} onClick={() => setScope('mine')}>
              Mine
            </button>
          </div>
        </div>
      )}

      {today.loading && !today.data ? <Loading label="Loading your desk" /> : null}
      <ErrorNote message={today.error} />

      {today.data && visible.length === 0 && (
        <div className="mt-6">
          <Empty title={scope === 'mine' ? 'Nothing assigned to you' : 'No tasks yet'}>
            {scope === 'mine'
              ? 'Switch to Everything to see the whole label.'
              : 'Add the first task above, or start with the setup list every label needs.'}
          </Empty>
          {scope !== 'mine' && (today.data.open.length + today.data.doneToday.length === 0) ? <StarterTasks onDone={today.reload} /> : null}
        </div>
      )}

      {sections.map(({ key, title, dot }) =>
        groups[key].length ? (
          <section key={key} className="mt-8">
            <SectionTitle dot={dot} title={title} count={groups[key].length} />
            <ul className="rows">
              {groups[key].map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  now={now}
                  timeZone={timeZone}
                  highlight={justDone.has(task.id)}
                  onChanged={today.reload}
                  onDone={markJustDone}
                />
              ))}
            </ul>
          </section>
        ) : null,
      )}

      {today.data && today.data.doneToday.length > 0 && (
        <details className="mt-8">
          <summary className="cursor-pointer py-2 text-[0.9375rem] font-semibold text-muted">
            Done today <span className="text-sm font-normal tabular-nums text-faint">{today.data.doneToday.length}</span>
          </summary>
          <ul className="rows">
            {today.data.doneToday.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                now={now}
                timeZone={timeZone}
                highlight={justDone.has(task.id)}
                onChanged={today.reload}
                onDone={markJustDone}
              />
            ))}
          </ul>
        </details>
      )}

      {waiting.length > 0 && (
        <section className="mt-8">
          <SectionTitle title="Your requests waiting for a decision" count={waiting.length} />
          <ul className="rows">
            {waiting.map((approval) => (
              <ApprovalRow key={approval.id} approval={approval} canDecideIt={false} onDecided={today.reload} />
            ))}
          </ul>
        </section>
      )}

      <p className="mt-10 text-sm text-muted">
        {memberName(me.id)} on {org.name}. Times are {zoneLabel(timeZone)}.
      </p>
    </div>
  )
}

function QuickAdd({ timeZone, onAdded }: { timeZone: string; onAdded: () => void }) {
  const { org, me, members, artists } = useWorkspace()
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const [artistId, setArtistId] = useState('')
  const [assignee, setAssignee] = useState(me.id)
  const [priority, setPriority] = useState<TaskPriority>('normal')
  const [more, setMore] = useState(false)
  const action = useAction()
  const todayKey = dayKey(new Date(), timeZone)
  const extrasChanged = priority !== 'normal' || assignee !== me.id

  async function add(event: FormEvent) {
    event.preventDefault()
    const clean = title.trim()
    if (!clean) {
      action.setError('Write what needs doing first.')
      return
    }
    const added = await action.run(async () => {
      ok(
        await db()
          .from('tasks')
          .insert({
            org_id: org.id,
            title: clean.slice(0, 200),
            artist_id: artistId || null,
            assigned_to: assignee || null,
            priority,
            due_at: due ? endOfDayISO(due, timeZone) : null,
          }),
      )
    })
    if (added) {
      setTitle('')
      setDue('')
      setPriority('normal')
      onAdded()
    }
  }

  const quick = (label: string, key: string) => (
    <button type="button" className="chip" aria-pressed={due === key} onClick={() => setDue(due === key ? '' : key)}>
      {label}
    </button>
  )

  return (
    <form
      onSubmit={add}
      className="rounded-xl border border-line-strong bg-raised p-2.5 shadow-[0_1px_2px_rgb(0_0_0/0.04)] focus-within:border-focus"
      noValidate
    >
      <div className="flex items-center gap-2">
        <input
          className="min-w-0 flex-1 bg-transparent px-1.5 py-1.5 text-base outline-none placeholder:text-faint"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add a task"
          aria-label="New task"
          maxLength={200}
        />
        <Button type="submit" variant="primary" busy={action.busy} className="min-h-[2.25rem]">
          Add
        </Button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line px-0.5 pt-2.5">
        {quick('Today', todayKey)}
        {quick('Tomorrow', addDays(todayKey, 1))}
        <input
          type="date"
          className="input input-sm w-auto"
          value={due}
          min={todayKey}
          onChange={(e) => setDue(e.target.value)}
          aria-label="Due date"
        />
        {artists.length > 0 && (
          <select
            className="input input-sm w-auto"
            value={artistId}
            onChange={(e) => setArtistId(e.target.value)}
            aria-label="Artist"
          >
            <option value="">No artist</option>
            {artists.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          className="px-1 text-sm font-medium text-muted underline-offset-4 hover:text-ink hover:underline md:hidden"
          aria-expanded={more}
          onClick={() => setMore((v) => !v)}
        >
          {more ? 'Less' : extrasChanged ? 'More (set)' : 'More'}
        </button>
        {/* On phones these sit behind "More"; on wider screens they fit on the row. */}
        <div className={`${more ? 'flex' : 'hidden'} w-full flex-wrap items-center gap-2 md:contents`}>
          {members.length > 1 && (
            <select
              className="input input-sm w-auto"
              value={assignee}
              onChange={(e) => setAssignee(e.target.value)}
              aria-label="Who's doing it"
            >
              <option value="">Unassigned</option>
              {members.map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.user_id === me.id ? 'Me' : m.name}
                </option>
              ))}
            </select>
          )}
          <select
            className="input input-sm w-auto"
            value={priority}
            onChange={(e) => setPriority(e.target.value as TaskPriority)}
            aria-label="Priority"
          >
            {(['urgent', 'high', 'normal', 'low'] as const).map((p) => (
              <option key={p} value={p}>
                {PRIORITY_LABELS[p]} priority
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="mt-2">
        <ErrorNote message={action.error} />
      </div>
    </form>
  )
}

function TaskRow({
  task,
  now,
  timeZone,
  highlight,
  onChanged,
  onDone,
}: {
  task: Task
  now: Date
  timeZone: string
  highlight: boolean
  onChanged: () => void
  onDone: (id: string) => void
}) {
  const { me, myLinks, artistById, memberName } = useWorkspace()
  const [expanded, setExpanded] = useState(false)
  // Shows the tick at once; cleared when fresh data arrives or the save fails.
  const [optimistic, setOptimistic] = useState<TaskStatus | null>(null)
  useEffect(() => {
    setOptimistic(null)
  }, [task.status])
  const status = optimistic ?? task.status
  const action = useAction()
  const editable = canEditTask(me.role, task, me.id, myLinks)
  const done = status === 'done'
  const artist = task.artist_id ? artistById.get(task.artist_id) : undefined
  const dueInfo = task.due_at && isOpen(status) ? describeDue(task.due_at, now, timeZone) : null

  async function toggle() {
    const next: TaskStatus = done ? 'open' : 'done'
    setOptimistic(next)
    const saved = await action.run(async () => {
      ok(await db().from('tasks').update({ status: next }).eq('id', task.id))
    })
    if (!saved) {
      setOptimistic(null)
      return
    }
    if (next === 'done') onDone(task.id)
    onChanged()
  }

  return (
    <li className={highlight ? 'just-done' : undefined}>
      <div className="flex items-start gap-3 py-3">
        <input
          type="checkbox"
          className="check"
          checked={done}
          onChange={() => void toggle()}
          disabled={!editable || action.busy}
          aria-label={done ? `Mark "${task.title}" not done` : `Mark "${task.title}" done`}
        />
        <div className="min-w-0 flex-1">
          <button
            type="button"
            className="block w-full text-left"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
          >
            <span className={`font-medium ${done ? 'text-muted line-through' : ''}`}>{task.title}</span>
          </button>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted">
            {dueInfo ? <span className={TONE_CLASS[dueInfo.tone]}>{dueInfo.text}</span> : null}
            {task.priority === 'urgent' ? <span className="font-medium text-danger">Urgent</span> : null}
            {task.priority === 'high' ? <span className="font-medium text-warn">High priority</span> : null}
            {status === 'in_progress' || status === 'waiting' ? <span>{STATUS_LABELS[status]}</span> : null}
            {task.assigned_to && task.assigned_to !== me.id ? <span>With {memberName(task.assigned_to)}</span> : null}
            {task.source !== 'manual' ? <span>Added by {task.source === 'agent' ? 'an assistant' : 'a rule'}</span> : null}
          </div>
          <ErrorNote message={action.error} />
        </div>
        {artist ? <ArtistChip artist={artist} className="mt-0.5 max-w-[40%] shrink-0 sm:max-w-[13rem]" /> : null}
      </div>
      {expanded ? (
        <TaskEditor
          task={task}
          timeZone={timeZone}
          editable={editable}
          canDelete={canDeleteTask(me.role, task, me.id)}
          onClose={() => setExpanded(false)}
          onSaved={() => {
            setExpanded(false)
            onChanged()
          }}
        />
      ) : null}
    </li>
  )
}

function TaskEditor({
  task,
  timeZone,
  editable,
  canDelete,
  onClose,
  onSaved,
}: {
  task: Task
  timeZone: string
  editable: boolean
  canDelete: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const { members, artists, artistById, memberName, me } = useWorkspace()
  const initialDue = task.due_at ? dayKey(new Date(task.due_at), timeZone) : ''
  const [title, setTitle] = useState(task.title)
  const [details, setDetails] = useState(task.details ?? '')
  const [status, setStatus] = useState<TaskStatus>(task.status)
  const [priority, setPriority] = useState<TaskPriority>(task.priority)
  const [due, setDue] = useState(initialDue)
  const [assignee, setAssignee] = useState(task.assigned_to ?? '')
  const [artistId, setArtistId] = useState(task.artist_id ?? '')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const action = useAction()
  const artistHidden = Boolean(task.artist_id && !artistById.has(task.artist_id))
  const assigneeGone = Boolean(task.assigned_to && !members.some((m) => m.user_id === task.assigned_to))

  if (!editable) {
    return (
      <div className="mb-3 ml-8 rounded-lg border border-line bg-sunken p-3 text-sm">
        {task.details ? <p className="whitespace-pre-wrap">{task.details}</p> : <p className="text-muted">No notes.</p>}
        <p className="mt-2 text-muted">
          {STATUS_LABELS[task.status]}. {task.assigned_to ? `With ${memberName(task.assigned_to)}.` : 'Unassigned.'} You can view
          this task but not change it.
        </p>
      </div>
    )
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!title.trim()) {
      action.setError('A task needs a title.')
      return
    }
    // Send only what changed: moving a task is checked separately by the database.
    const patch: Partial<Task> = {}
    if (title.trim() !== task.title) patch.title = title.trim()
    if ((details.trim() || null) !== (task.details ?? null)) patch.details = details.trim() || null
    if (status !== task.status) patch.status = status
    if (priority !== task.priority) patch.priority = priority
    if (due !== initialDue) patch.due_at = due ? endOfDayISO(due, timeZone) : null
    if ((assignee || null) !== task.assigned_to) patch.assigned_to = assignee || null
    if ((artistId || null) !== task.artist_id) patch.artist_id = artistId || null
    if (!Object.keys(patch).length) {
      onClose()
      return
    }
    const saved = await action.run(async () => {
      ok(await db().from('tasks').update(patch).eq('id', task.id))
    })
    if (saved) onSaved()
  }

  async function remove() {
    const removed = await action.run(async () => {
      ok(await db().from('tasks').delete().eq('id', task.id))
    })
    if (removed) onSaved()
  }

  return (
    <form onSubmit={save} className="mb-4 grid gap-3 rounded-lg border border-line bg-sunken p-3 sm:ml-8 sm:grid-cols-2" noValidate>
      <Field label="Task" className="sm:col-span-2">
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
      </Field>
      <Field label="Notes" className="sm:col-span-2">
        <textarea
          className="input"
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          maxLength={4000}
          placeholder="Links, file names, who to chase"
        />
      </Field>
      <Field label="Status">
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value as TaskStatus)}>
          {(Object.keys(STATUS_LABELS) as TaskStatus[]).map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Priority">
        <select className="input" value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)}>
          {(['urgent', 'high', 'normal', 'low'] as const).map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABELS[p]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Due date">
        <input type="date" className="input" value={due} onChange={(e) => setDue(e.target.value)} />
      </Field>
      <Field label="Who's doing it">
        <select className="input" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
          <option value="">Unassigned</option>
          {assigneeGone && task.assigned_to ? <option value={task.assigned_to}>Someone no longer on the team</option> : null}
          {members.map((m) => (
            <option key={m.user_id} value={m.user_id}>
              {m.user_id === me.id ? 'Me' : m.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Artist" className="sm:col-span-2">
        <select className="input" value={artistId} onChange={(e) => setArtistId(e.target.value)}>
          <option value="">No artist</option>
          {artistHidden && task.artist_id ? <option value={task.artist_id}>An artist you&rsquo;re not on</option> : null}
          {artists.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </Field>
      <div className="sm:col-span-2">
        <ErrorNote message={action.error} />
      </div>
      {confirmDelete ? (
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <span className="text-sm">Delete this task for everyone? This can&rsquo;t be undone.</span>
          <Button variant="danger" onClick={() => void remove()} busy={action.busy}>
            Delete task
          </Button>
          <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
            Keep it
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" variant="primary" busy={action.busy}>
            Save task
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          {canDelete ? (
            <Button variant="danger" className="ml-auto" onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
          ) : null}
        </div>
      )}
    </form>
  )
}

function ApprovalRow({
  approval,
  canDecideIt,
  onDecided,
}: {
  approval: Approval
  canDecideIt: boolean
  onDecided: () => void
}) {
  const { artistById, memberName } = useWorkspace()
  const [declining, setDeclining] = useState(false)
  const [note, setNote] = useState('')
  const action = useAction()
  const artist = approval.artist_id ? artistById.get(approval.artist_id) : undefined
  const requester = approval.requested_by_agent
    ? `the ${approval.requested_by_agent.replace(/[-_]/g, ' ')} assistant`
    : memberName(approval.requested_by)

  async function decide(approve: boolean) {
    const decided = await action.run(async () => {
      ok(
        await db().rpc('decide_approval', {
          p_approval: approval.id,
          p_approve: approve,
          p_note: note.trim() || null,
        }),
      )
    })
    if (decided) onDecided()
  }

  return (
    <li className="py-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-medium">{approval.summary}</p>
          <p className="text-sm text-muted">
            {kindLabel(approval.kind)}. Asked by {requester}, {timeAgo(approval.created_at, new Date())}.
          </p>
        </div>
        {artist ? <ArtistChip artist={artist} className="mt-0.5 max-w-[40%] shrink-0 sm:max-w-[13rem]" /> : null}
      </div>
      {canDecideIt && !declining ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => void decide(true)} busy={action.busy}>
            Approve
          </Button>
          <Button variant="quiet" onClick={() => setDeclining(true)} disabled={action.busy}>
            Decline
          </Button>
        </div>
      ) : null}
      {canDecideIt && declining ? (
        <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-end">
          <Field label="Reason (optional)">
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
          </Field>
          <Button variant="danger" onClick={() => void decide(false)} busy={action.busy}>
            Decline request
          </Button>
          <Button variant="ghost" onClick={() => setDeclining(false)}>
            Cancel
          </Button>
        </div>
      ) : null}
      {!canDecideIt ? <p className="mt-1 text-sm text-muted">Waiting for the artist&rsquo;s manager or a label admin.</p> : null}
      <ErrorNote message={action.error} />
    </li>
  )
}

function StarterTasks({ onDone }: { onDone: () => void }) {
  const { org } = useWorkspace()
  const action = useAction()
  async function add() {
    const done = await action.run(async () =>
      ok(await db().from('tasks').insert(LABEL_SETUP_TASKS.map((t) => ({ org_id: org.id, title: t.title, details: t.details, priority: t.priority })))),
    )
    if (done) onDone()
  }
  return (
    <div className="mt-4 card p-5">
      <p className="font-semibold">The label setup list</p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
        {LABEL_SETUP_TASKS.map((t) => (
          <li key={t.title}>{t.title}</li>
        ))}
      </ul>
      <Button variant="primary" className="mt-4" busy={action.busy} onClick={() => void add()}>
        Add these {LABEL_SETUP_TASKS.length} tasks
      </Button>
      <ErrorNote message={action.error} />
    </div>
  )
}

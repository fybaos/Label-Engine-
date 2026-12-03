import { useState, type FormEvent } from 'react'
import { Button, ErrorNote, Field, Note, PageHeader } from '../components/ui'
import { useAction } from '../lib/hooks'
import { canManageTeam, ROLE_HELP, ROLE_LABELS, ROLE_ORDER } from '../lib/roles'
import { db, ok, value } from '../lib/supabase'
import { isValidEmail } from '../lib/text'
import type { AppRole } from '../lib/types'
import { useWorkspace, type Member } from '../workspace'

export function TeamScreen() {
  const { org, me, members } = useWorkspace()
  const isAdmin = canManageTeam(me.role)

  return (
    <div>
      <PageHeader title="Team">Who&rsquo;s on {org.name} and what each person can do.</PageHeader>

      {isAdmin ? <AddPerson /> : null}

      <ul className="rows mt-6">
        {members.map((member) => (
          <MemberRow key={member.user_id} member={member} isAdmin={isAdmin} />
        ))}
      </ul>

      <details className="mt-8">
        <summary className="cursor-pointer py-2 text-[0.9375rem] font-semibold text-muted">What each role can do</summary>
        <dl className="mt-2 grid gap-3">
          {ROLE_ORDER.map((role) => (
            <div key={role}>
              <dt className="font-semibold">{ROLE_LABELS[role]}</dt>
              <dd className="text-muted">{ROLE_HELP[role]}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-sm text-muted">
          Roles are enforced by the database itself, not just hidden in the app. Every change is written to a history that
          nobody can edit.
        </p>
      </details>
    </div>
  )
}

function AddPerson() {
  const { org, reload } = useWorkspace()
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<AppRole>('collaborator')
  const [added, setAdded] = useState<string | null>(null)
  const action = useAction()

  async function add(event: FormEvent) {
    event.preventDefault()
    setAdded(null)
    if (!isValidEmail(email)) {
      action.setError('Enter their full email address.')
      return
    }
    const done = await action.run(async () => {
      value<string>(await db().rpc('add_member', { p_org: org.id, p_email: email.trim(), p_role: role }))
    })
    if (done) {
      setAdded(email.trim())
      setEmail('')
      reload()
    }
  }

  return (
    <form onSubmit={add} className="grid gap-3 rounded-xl border border-line bg-sunken p-4 sm:grid-cols-[1fr_12rem_auto] sm:items-end" noValidate>
      <Field label="Add someone by email">
        <input
          className="input"
          type="email"
          inputMode="email"
          autoComplete="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </Field>
      <Field label="Role">
        <select className="input" value={role} onChange={(e) => setRole(e.target.value as AppRole)}>
          {ROLE_ORDER.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
      </Field>
      <Button type="submit" variant="primary" busy={action.busy}>
        Add to team
      </Button>
      <p className="text-sm text-muted sm:col-span-3">
        They need to open Fyba OS and sign in once before you can add them. Then give them access to the artists they work on
        from the Artists page.
      </p>
      <div className="sm:col-span-3">
        <ErrorNote message={action.error} />
        {added ? <Note>Added {added} to the team.</Note> : null}
      </div>
    </form>
  )
}

function MemberRow({ member, isAdmin }: { member: Member; isAdmin: boolean }) {
  const { org, me, reload } = useWorkspace()
  const [confirmRemove, setConfirmRemove] = useState(false)
  const action = useAction()
  const isMe = member.user_id === me.id

  async function changeRole(role: AppRole) {
    const changed = await action.run(async () => {
      ok(await db().rpc('set_member_role', { p_org: org.id, p_user: member.user_id, p_role: role }))
    })
    if (changed) reload()
  }

  async function remove() {
    const removed = await action.run(async () => {
      ok(await db().rpc('remove_member', { p_org: org.id, p_user: member.user_id }))
    })
    if (removed) reload()
  }

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">
            {member.name}
            {isMe ? <span className="text-muted"> (you)</span> : null}
          </p>
          {member.email && member.email !== member.name ? <p className="truncate text-sm text-muted">{member.email}</p> : null}
        </div>
        {isAdmin ? (
          <select
            className="input w-auto min-w-[11rem]"
            value={member.role}
            onChange={(e) => void changeRole(e.target.value as AppRole)}
            disabled={action.busy}
            aria-label={`Role for ${member.name}`}
          >
            {ROLE_ORDER.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-sm text-muted">{ROLE_LABELS[member.role]}</span>
        )}
        {isAdmin && !confirmRemove ? (
          <Button variant="ghost" onClick={() => setConfirmRemove(true)}>
            {isMe ? 'Leave' : 'Remove'}
          </Button>
        ) : null}
      </div>
      {confirmRemove ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-sm">
            {isMe
              ? `Leave ${org.name}? You'll lose access straight away.`
              : `Remove ${member.name} from ${org.name}? Their open tasks become unassigned.`}
          </span>
          <Button variant="danger" onClick={() => void remove()} busy={action.busy}>
            {isMe ? 'Leave label' : 'Remove from team'}
          </Button>
          <Button variant="ghost" onClick={() => setConfirmRemove(false)}>
            Cancel
          </Button>
        </div>
      ) : null}
      <ErrorNote message={action.error} />
    </li>
  )
}

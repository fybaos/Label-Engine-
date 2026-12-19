// Pages that open without signing in: a contact's DJ pack (#/p/<token>) and
// the QR sign-up at an event (#/e/<token>).
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Download } from 'lucide-react'
import { Button, ErrorNote, Field } from '../components/ui'
import { useAction, useLoad } from '../lib/hooks'
import { CONTACT_KIND_LABELS, type ContactKind } from '../lib/network'
import { db, value } from '../lib/supabase'

function Page({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div className="min-h-dvh px-4 pb-16 pt-[max(2rem,env(safe-area-inset-top))] md:px-8 md:pt-14">
      <main className="mx-auto w-full max-w-xl">
        {label ? <p className="mb-6 text-[0.9375rem] font-semibold">{label}</p> : null}
        {children}
        <p className="mt-16 text-sm text-faint">Sent with Fyba OS</p>
      </main>
    </div>
  )
}

interface PackView {
  label: string
  title: string
  note: string | null
  for: string
  tracks: { id: string; title: string; path: string }[]
}

export function PackDownloadPage({ token }: { token: string }) {
  const view = useLoad<PackView | null>(async () => value<PackView | null>(await db().rpc('pack_open', { p_token: token })), token)
  const action = useAction()
  useEffect(() => {
    document.title = view.data ? `${view.data.title} – ${view.data.label}` : 'Your pack'
  }, [view.data])

  if (view.data === undefined) return <Page>{view.error ? <ErrorNote message={view.error} /> : <p className="text-muted">Loading…</p>}</Page>
  if (view.data === null) {
    return (
      <Page>
        <h1 className="text-[1.75rem]">This link is off</h1>
      </Page>
    )
  }
  const data = view.data

  async function get(track: PackView['tracks'][number]) {
    await action.run(async () => {
      const path = value<string>(await db().rpc('pack_download', { p_token: token, p_track: track.id }))
      const url = db().storage.from('packs').getPublicUrl(path, { download: `${track.title}.mp3` }).data.publicUrl
      window.location.href = url
    })
  }

  return (
    <Page label={data.label}>
      <h1 className="text-[1.75rem] leading-tight md:text-[2.25rem]">{data.title}</h1>
      <p className="mt-2 text-muted">For {data.for}. Please don’t share this link.</p>
      {data.note ? <p className="mt-4 whitespace-pre-wrap">{data.note}</p> : null}
      <ul className="rows mt-8">
        {data.tracks.map((t) => (
          <li key={t.id} className="flex items-center gap-4 py-3">
            <span className="min-w-0 flex-1 font-medium">{t.title}</span>
            <Button variant="quiet" busy={action.busy} onClick={() => void get(t)}>
              <Download size={16} aria-hidden="true" /> MP3
            </Button>
          </li>
        ))}
      </ul>
      <ErrorNote message={action.error} />
    </Page>
  )
}

interface EventView {
  event: string
  label: string
  place: string | null
}

const KINDS = Object.keys(CONTACT_KIND_LABELS) as ContactKind[]

export function EventSignUpPage({ token }: { token: string }) {
  const view = useLoad<EventView | null>(async () => value<EventView | null>(await db().rpc('event_card', { p_token: token })), token)
  const action = useAction()
  const [done, setDone] = useState(false)
  const [f, setF] = useState({ name: '', kind: 'dj' as ContactKind, outlet: '', email: '', phone: '', instagram: '' })
  const [consent, setConsent] = useState(false)
  const set = (key: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [key]: e.target.value })

  if (view.data === undefined) return <Page>{view.error ? <ErrorNote message={view.error} /> : <p className="text-muted">Loading…</p>}</Page>
  if (view.data === null) {
    return (
      <Page>
        <h1 className="text-[1.75rem]">This sign-up is closed</h1>
      </Page>
    )
  }
  const data = view.data

  async function submit(event: FormEvent) {
    event.preventDefault()
    const sent = await action.run(async () => {
      const result = await db().rpc('event_sign_up', {
        p_token: token,
        p_name: f.name,
        p_kind: f.kind,
        p_outlet: f.outlet,
        p_email: f.email,
        p_phone: f.phone,
        p_instagram: f.instagram,
        p_consent: consent,
      })
      if (result.error) throw result.error
    })
    if (sent) setDone(true)
  }

  if (done) {
    return (
      <Page label={data.label}>
        <h1 className="text-[1.75rem]">Thanks, {f.name.split(' ')[0]}</h1>
        <p className="mt-2 text-muted">{data.label} will be in touch.</p>
      </Page>
    )
  }

  return (
    <Page label={data.label}>
      <h1 className="text-[1.75rem] leading-tight">{data.event}</h1>
      {data.place ? <p className="mt-1 text-muted">{data.place}</p> : null}
      <form onSubmit={submit} className="mt-8 grid gap-4">
        <Field label="Name">
          <input className="input" value={f.name} onChange={set('name')} maxLength={120} autoComplete="name" required />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="I’m a">
            <select className="input" value={f.kind} onChange={set('kind')}>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {CONTACT_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Station or outlet">
            <input className="input" value={f.outlet} onChange={set('outlet')} maxLength={160} />
          </Field>
        </div>
        <Field label="Email">
          <input className="input" type="email" value={f.email} onChange={set('email')} maxLength={254} autoComplete="email" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="WhatsApp">
            <input className="input" type="tel" value={f.phone} onChange={set('phone')} maxLength={40} autoComplete="tel" />
          </Field>
          <Field label="Instagram">
            <input className="input" value={f.instagram} onChange={set('instagram')} maxLength={31} placeholder="@" />
          </Field>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="check mt-0.5" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>{data.label} can contact me about music and send me promos. I can ask them to stop at any time.</span>
        </label>
        <ErrorNote message={action.error} />
        <div>
          <Button type="submit" variant="primary" busy={action.busy} disabled={!consent}>
            Send
          </Button>
        </div>
      </form>
    </Page>
  )
}

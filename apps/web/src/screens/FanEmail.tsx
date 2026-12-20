// Email to fans who signed up on an artist's smart links. Written here, sent
// by the worker through the label's email provider, only to fans who agreed
// and haven't left. Every email has the fan's own unsubscribe link.
import { useEffect, useMemo, useState } from 'react'
import { Button, Dot, ErrorNote, Field, Note, SectionTitle } from '../components/ui'
import { NotSetUp, callWorker, useConnectSetup } from '../lib/api'
import { BLAST_COLUMNS, BLAST_STATUS_LABELS, draftBlast, personalise, type FanBlast } from '../lib/blast'
import type { Release } from '../lib/catalog'
import { useAction, useLoad } from '../lib/hooks'
import { countryName } from '../lib/launch'
import { formatDay, formatWhen } from '../lib/studio'
import { db, ok, rows, value } from '../lib/supabase'
import { deviceTimeZone } from '../lib/time'

export function FanEmail({ release, artist, countries }: { release: Release; artist: string; countries: string[] }) {
  const setup = useConnectSetup()
  const action = useAction()
  const blasts = useLoad<FanBlast[]>(
    async () =>
      rows<FanBlast>(
        await db().from('fan_blasts').select(BLAST_COLUMNS).eq('artist_id', release.artist_id).order('created_at', { ascending: false }).limit(50),
      ),
    release.artist_id,
  )
  const starter = useMemo(
    () =>
      draftBlast({
        artist,
        title: release.title,
        link: release.link_slug ? `${window.location.origin}/l/${release.link_slug}` : null,
        releaseDate: release.release_date ? formatDay(release.release_date) : null,
      }),
    [artist, release.title, release.link_slug, release.release_date],
  )
  const [subject, setSubject] = useState(starter.subject)
  const [body, setBody] = useState(starter.body)
  const [only, setOnly] = useState<string[]>([])
  const [reach, setReach] = useState<number | null>(null)
  const [sentNote, setSentNote] = useState<string | null>(null)
  const [needsSetup, setNeedsSetup] = useState(false)

  useEffect(() => {
    let live = true
    db()
      .rpc('blast_audience', { p_artist: release.artist_id, p_countries: only })
      .then((r) => {
        if (live) setReach(r.error ? null : value<number>(r))
      })
    return () => {
      live = false
    }
  }, [release.artist_id, only])

  async function save() {
    if (!subject.trim() || !body.trim()) return action.setError('Write the subject and the message.')
    const done = await action.run(async () =>
      ok(
        await db()
          .from('fan_blasts')
          .insert({ org_id: release.org_id, artist_id: release.artist_id, release_id: release.id, subject: subject.trim(), body: body.trim(), countries: only }),
      ),
    )
    if (done) blasts.reload()
  }
  async function send(blast: FanBlast) {
    setSentNote(null)
    setNeedsSetup(false)
    const done = await action.run(async () => {
      try {
        const result = await callWorker<{ sent: number; failed: number }>('/api/blast/send', { blast: blast.id })
        setSentNote(`Sent to ${result.sent} fan${result.sent === 1 ? '' : 's'}${result.failed ? `, ${result.failed} didn’t go` : ''}.`)
      } catch (error) {
        if (error instanceof NotSetUp) setNeedsSetup(true)
        else throw error
      }
    })
    if (done) blasts.reload()
  }
  async function remove(id: string) {
    const done = await action.run(async () => ok(await db().from('fan_blasts').delete().eq('id', id)))
    if (done) blasts.reload()
  }

  const list = blasts.data ?? []
  return (
    <section className="mt-10">
      <SectionTitle title="Email fans" />
      <div className="mt-2 grid gap-3">
        <Field label="Subject">
          <input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={150} />
        </Field>
        <Field label="Message" hint="{name} becomes each fan’s first name.">
          <textarea className="input min-h-40" value={body} onChange={(e) => setBody(e.target.value)} maxLength={10000} />
        </Field>
        {countries.length > 1 ? (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Countries">
            <button type="button" className="chip" aria-pressed={only.length === 0} onClick={() => setOnly([])}>
              Everyone
            </button>
            {countries.map((c) => (
              <button
                key={c}
                type="button"
                className="chip"
                aria-pressed={only.includes(c)}
                onClick={() => setOnly((o) => (o.includes(c) ? o.filter((x) => x !== c) : [...o, c]))}
              >
                {countryName(c)}
              </button>
            ))}
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="quiet" busy={action.busy} onClick={() => void save()}>
            Save draft
          </Button>
          <span className="text-sm text-muted">
            {reach === null ? '' : `Goes to ${reach} fan${reach === 1 ? '' : 's'}`}
          </span>
        </div>
        <details className="text-sm text-muted">
          <summary className="cursor-pointer">Preview</summary>
          <pre className="mt-2 whitespace-pre-wrap rounded-xl bg-sunken p-3 font-sans text-ink">{personalise(body, 'Keisha')}</pre>
        </details>
      </div>

      {list.length ? (
        <ul className="rows mt-4">
          {list.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{b.subject}</span>
                <span className="block text-sm text-muted">
                  {b.status === 'sent'
                    ? `${b.sent_count} sent${b.sent_at ? ` · ${formatWhen(b.sent_at, deviceTimeZone())}` : ''}`
                    : b.countries.length
                      ? b.countries.map(countryName).join(', ')
                      : 'Everyone'}
                </span>
              </span>
              <span className="flex items-center gap-2 text-sm text-muted">
                <Dot tone={b.status === 'sent' ? 'green' : b.status === 'failed' ? 'red' : b.status === 'sending' ? 'amber' : 'none'} />
                {BLAST_STATUS_LABELS[b.status]}
              </span>
              {b.status === 'draft' ? (
                <>
                  <Button variant="primary" busy={action.busy} onClick={() => void send(b)}>
                    Send
                  </Button>
                  <Button variant="ghost" busy={action.busy} onClick={() => void remove(b.id)}>
                    Delete
                  </Button>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {sentNote ? <Note>{sentNote}</Note> : null}
      {needsSetup || (!setup.email && list.some((b) => b.status === 'draft')) ? (
        <p className="mt-3 rounded-xl border border-line p-3 text-sm text-muted">
          To send, add an email service once: make a free account at resend.com, verify your domain, then add <code className="text-ink">RESEND_API_KEY</code> and{' '}
          <code className="text-ink">BLAST_FROM</code> (like <code className="text-ink">Fyba &lt;music@yourdomain.com&gt;</code>) to the fyba-os Worker in Cloudflare.
        </p>
      ) : null}
      <ErrorNote message={action.error ?? blasts.error} />
    </section>
  )
}

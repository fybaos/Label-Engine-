import { useEffect, useState, type FormEvent } from 'react'
import { Button, ErrorNote, Field, Loading, Note, PageHeader } from '../components/ui'
import { useAction, useLoad } from '../lib/hooks'
import { canSeeStudio } from '../lib/roles'
import { CURRENCY_CODES, currencyName, timeZoneOptions } from '../lib/places'
import { db, ok, rows } from '../lib/supabase'
import type { Profile } from '../lib/types'
import { useWorkspace } from '../workspace'
import { readTheme, saveTheme, THEMES, type Theme } from '../lib/theme'
import { useVideoSetup } from '../lib/videoClient'
import { useAgentSetup } from '../lib/agentClient'

export function SettingsScreen() {
  const { me, org } = useWorkspace()
  return (
    <div>
      <PageHeader title="Settings" />
      {canSeeStudio(me.role) ? (
        <p className="-mt-3 mb-6 md:hidden">
          <a className="btn btn-quiet" href="#/team">
            Team and access
          </a>
        </p>
      ) : null}
      <LookSettings />
      <ProfileSettings />
      <AiSettings />
      {me.role === 'label_admin' ? <EngineSettings key={`engine-${org.id}`} /> : null}
      {me.role === 'label_admin' ? <LabelSettings key={org.id} /> : null}
      <section className="mt-10 border-t border-line pt-6">
        <h2 className="text-lg">Account</h2>
        <p className="mt-1 text-muted">
          Signed in as <span className="text-ink">{me.email}</span>.
        </p>
        <div className="mt-3">
          <Button variant="quiet" onClick={() => void db().auth.signOut()}>
            Sign out
          </Button>
        </div>
      </section>
    </div>
  )
}

function LookSettings() {
  const [theme, setTheme] = useState<Theme>(readTheme)
  return (
    <section className="mb-10">
      <h2 className="text-lg">Look</h2>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:max-w-md">
        {THEMES.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={theme === t.id}
            onClick={() => {
              saveTheme(t.id)
              setTheme(t.id)
            }}
            className={`rounded-2xl border p-3 text-left ${theme === t.id ? 'border-accent' : 'border-line hover:border-line-strong'}`}
          >
            <span className="flex h-14 items-end rounded-xl p-2" style={{ background: t.swatch }}>
              <span className="h-2 w-10 rounded-full" style={{ background: t.accent }} />
            </span>
            <span className="mt-2 block font-semibold">{t.name}</span>
            <span className="block text-sm text-muted">{t.blurb}</span>
          </button>
        ))}
      </div>
    </section>
  )
}

interface EngineStatus {
  on: boolean
  publishing: boolean
  last_daily: string | null
  last_weekly: string | null
}

/** The engine: what Fyba OS does each day by itself, and the switch to stop it. */
function EngineSettings() {
  const { org } = useWorkspace()
  const status = useLoad<EngineStatus | null>(async () => {
    const result = await db().rpc('engine_status', { p_org: org.id })
    ok(result)
    return (result.data as EngineStatus | null) ?? null
  }, org.id)
  const action = useAction()
  const s = status.data
  const when = (at: string | null) =>
    at ? new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(at)) : 'not yet'

  return (
    <section className="mt-10 border-t border-line pt-6">
      <h2 className="text-lg">Engine</h2>
      <p className="mt-1 max-w-xl text-muted">What Fyba OS does by itself, on your label's clock. It adds tasks, drafts and notes. It never posts, sends or spends without your OK.</p>
      {!s ? (
        status.error ? <ErrorNote message={status.error} /> : <Loading />
      ) : (
        <>
          <ul className="mt-4 grid max-w-xl gap-2 text-sm">
            <li><span className="font-semibold">Every morning:</span> checks, songs that need a push, launch plans and draft posts, and your note on Home.</li>
            <li><span className="font-semibold">Every Monday:</span> the weekly report.</li>
            <li>
              <span className="font-semibold">Approved posts:</span>{' '}
              {s.publishing ? 'go out at their time, with retries.' : 'go out by themselves once an account is connected in Content.'}
            </li>
          </ul>
          <p className="mt-3 text-sm text-muted">
            Last morning run {when(s.last_daily)} · last weekly report {when(s.last_weekly)}
          </p>
          <ErrorNote message={action.error} />
          <div className="mt-4">
            <Button
              variant={s.on ? 'quiet' : 'primary'}
              busy={action.busy}
              onClick={() =>
                void action
                  .run(async () => ok(await db().rpc('set_engine_on', { p_org: org.id, p_on: !s.on })))
                  .then((done) => done && status.reload())
              }
            >
              {s.on ? 'Turn the engine off' : 'Turn the engine on'}
            </Button>
          </div>
        </>
      )}
    </section>
  )
}

/** Whether the AI helpers have a Claude API key. The key itself lives in Cloudflare, never in the app. */
function AiSettings() {
  const setup = useAgentSetup()
  const video = useVideoSetup()
  return (
    <section className="mt-10 border-t border-line pt-6">
      <h2 className="text-lg">AI helpers</h2>
      {setup === 'ready' ? (
        <p className="mt-1 text-muted">Ask Fyba and the helpers are on, using your Claude API key. Each answer is billed to that key.</p>
      ) : (
        <div className="mt-1 grid gap-2 text-muted">
          <p>Ask Fyba answers from the written guides now. To get answers to any question, and the helpers, add your Claude API key:</p>
          <ol className="ml-5 list-decimal">
            <li>Create a key at console.anthropic.com (API keys). It&apos;s billed per use.</li>
            <li>In Cloudflare, open Workers &amp; Pages → fyba-os → Settings → Variables and secrets.</li>
            <li>Add a secret named ANTHROPIC_API_KEY with the key, then deploy.</li>
          </ol>
        </div>
      )}
      <h3 className="mt-6 text-[0.9375rem]">AI video</h3>
      {video === 'ready' ? (
        <p className="mt-1 text-muted">Higgsfield is connected. Each video uses your Higgsfield credits.</p>
      ) : (
        <div className="mt-1 grid gap-2 text-muted">
          <p>To make TikTok and meme videos with Higgsfield:</p>
          <ol className="ml-5 list-decimal">
            <li>Create an API key at console.higgsfield.ai. You get a key ID and a secret.</li>
            <li>In Cloudflare, add the secrets HIGGSFIELD_API_KEY_ID and HIGGSFIELD_API_KEY_SECRET, then deploy.</li>
          </ol>
        </div>
      )}
    </section>
  )
}

function ProfileSettings() {
  const { me, reload } = useWorkspace()
  const profile = useLoad(async () => {
    const result = await db().from('profiles').select('id, email, display_name, stage_name, phone').eq('id', me.id).limit(1)
    return rows<Profile>(result)[0] ?? null
  }, me.id)
  const [displayName, setDisplayName] = useState('')
  const [stageName, setStageName] = useState('')
  const [phone, setPhone] = useState('')
  const [saved, setSaved] = useState(false)
  const action = useAction()

  useEffect(() => {
    if (!profile.data) return
    setDisplayName(profile.data.display_name ?? '')
    setStageName(profile.data.stage_name ?? '')
    setPhone(profile.data.phone ?? '')
  }, [profile.data])

  async function save(event: FormEvent) {
    event.preventDefault()
    setSaved(false)
    const done = await action.run(async () => {
      ok(
        await db()
          .from('profiles')
          .update({
            display_name: displayName.trim() || null,
            stage_name: stageName.trim() || null,
            phone: phone.trim() || null,
          })
          .eq('id', me.id),
      )
    })
    if (done) {
      setSaved(true)
      reload()
    }
  }

  if (profile.loading && !profile.data) return <Loading label="Loading your profile" />

  return (
    <section>
      <h2 className="text-lg">Your profile</h2>
      <p className="mt-1 text-muted">How you appear to your team.</p>
      <form onSubmit={save} className="mt-4 grid max-w-xl gap-4" noValidate>
        <Field label="Your name">
          <input className="input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={120} />
        </Field>
        <Field label="Stage or producer name" hint="Shown instead of your name when set.">
          <input className="input" value={stageName} onChange={(e) => setStageName(e.target.value)} maxLength={120} />
        </Field>
        <Field label="Phone" hint="Only people on your labels can see this.">
          <input className="input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} />
        </Field>
        <ErrorNote message={action.error ?? profile.error} />
        {saved ? <Note>Profile saved.</Note> : null}
        <div>
          <Button type="submit" variant="primary" busy={action.busy}>
            Save profile
          </Button>
        </div>
      </form>
    </section>
  )
}

function LabelSettings() {
  const { org, reloadOrgs } = useWorkspace()
  const [name, setName] = useState(org.name)
  const [currency, setCurrency] = useState(org.base_currency)
  const [timeZone, setTimeZone] = useState(org.home_timezone)
  const [saved, setSaved] = useState(false)
  const action = useAction()
  const currencies = CURRENCY_CODES.includes(org.base_currency as (typeof CURRENCY_CODES)[number])
    ? [...CURRENCY_CODES]
    : [org.base_currency, ...CURRENCY_CODES]

  async function save(event: FormEvent) {
    event.preventDefault()
    setSaved(false)
    if (!name.trim()) {
      action.setError('The label needs a name.')
      return
    }
    const done = await action.run(async () => {
      ok(
        await db()
          .from('organizations')
          .update({ name: name.trim(), base_currency: currency, home_timezone: timeZone })
          .eq('id', org.id),
      )
    })
    if (done) {
      setSaved(true)
      reloadOrgs()
    }
  }

  return (
    <section className="mt-10 border-t border-line pt-6">
      <h2 className="text-lg">Label</h2>
      <p className="mt-1 text-muted">
        Short name <span className="text-ink">{org.slug}</span>. That one is fixed.
      </p>
      <form onSubmit={save} className="mt-4 grid max-w-xl gap-4" noValidate>
        <Field label="Label name">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
        </Field>
        <Field label="Main currency">
          <select className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {currencies.map((code) => (
              <option key={code} value={code}>
                {code}, {currencyName(code)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Home time zone" hint="Scheduled jobs run on this clock.">
          <select className="input" value={timeZone} onChange={(e) => setTimeZone(e.target.value)}>
            {timeZoneOptions(org.home_timezone).map((zone) => (
              <option key={zone} value={zone}>
                {zone.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        </Field>
        <ErrorNote message={action.error} />
        {saved ? <Note>Label settings saved.</Note> : null}
        <div>
          <Button type="submit" variant="primary" busy={action.busy}>
            Save label settings
          </Button>
        </div>
      </form>
    </section>
  )
}

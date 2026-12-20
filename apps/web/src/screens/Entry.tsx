import { useState, type FormEvent, type ReactNode } from 'react'
import { Button, ErrorNote, Field, Wordmark } from '../components/ui'
import { useAction } from '../lib/hooks'
import { CURRENCY_CODES, currencyName, timeZoneOptions } from '../lib/places'
import { db, ok, value } from '../lib/supabase'
import { isValidEmail, isValidSlug, slugify } from '../lib/text'
import { deviceTimeZone } from '../lib/time'

function Centered({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-5 py-10">
      <div className="mb-8">
        <Wordmark large />
      </div>
      {children}
    </main>
  )
}

export function Splash() {
  return (
    <main className="grid min-h-dvh place-items-center" aria-busy="true">
      <Wordmark large />
    </main>
  )
}

export function SetupNeeded() {
  return (
    <Centered>
      <h1 className="text-[1.75rem]">Connect the database</h1>
      <p className="mt-2 text-muted">
        This copy of Fyba OS doesn&rsquo;t know which Supabase project to use yet. Create{' '}
        <code className="rounded bg-sunken px-1.5 py-0.5 text-ink">apps/web/.env.local</code> with these two lines, then
        restart the app:
      </p>
      <pre className="mt-4 overflow-x-auto rounded-xl border border-line bg-sunken p-4 text-sm leading-relaxed">
        {'VITE_SUPABASE_URL=https://<project>.supabase.co\nVITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_…'}
      </pre>
      <p className="mt-4 text-sm text-muted">Both values are in your Supabase project under Project Settings. Never use the secret key here.</p>
    </Centered>
  )
}

export function FullPageError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Centered>
      <h1 className="text-[1.75rem]">Can&rsquo;t load your label</h1>
      <p className="mt-2 text-danger">{message}</p>
      <div className="mt-6 flex gap-2">
        <Button variant="primary" onClick={onRetry}>
          Try again
        </Button>
        <Button variant="ghost" onClick={() => void db().auth.signOut()}>
          Sign out
        </Button>
      </div>
    </Centered>
  )
}

export function SignIn() {
  const [email, setEmail] = useState('')
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const action = useAction()

  async function sendCode(event?: FormEvent) {
    event?.preventDefault()
    const address = (sentTo ?? email).trim().toLowerCase()
    if (!isValidEmail(address)) {
      action.setError('Enter a full email address, like name@example.com.')
      return
    }
    await action.run(async () => {
      ok(
        await db().auth.signInWithOtp({
          email: address,
          options: { shouldCreateUser: true, emailRedirectTo: window.location.origin },
        }),
      )
      setSentTo(address)
      setCode('')
    })
  }

  async function verify(event: FormEvent) {
    event.preventDefault()
    const token = code.replace(/\s/g, '')
    if (!sentTo) return
    if (!/^\d{6,10}$/.test(token)) {
      action.setError('Enter the code from the email. It is at least 6 digits.')
      return
    }
    await action.run(async () => {
      ok(await db().auth.verifyOtp({ email: sentTo, token, type: 'email' }))
    })
  }

  if (sentTo) {
    return (
      <Centered>
        <h1 className="text-[1.75rem]">Check your email</h1>
        <p className="mt-2 text-muted">
          A sign-in link is on its way to <span className="text-ink">{sentTo}</span>. Open it on this device and you&rsquo;re
          in. It can take a minute to arrive; check spam if it doesn&rsquo;t.
        </p>
        {/* Emails carry a code too once a custom email sender is set up (see HANDOFF.md). */}
        <details className="mt-6 rounded-xl border border-line px-4 py-3">
          <summary className="cursor-pointer text-[0.9375rem] font-medium">Email has a code? Enter it here</summary>
          <form onSubmit={verify} className="mt-4 grid gap-4" noValidate>
            <Field label="Code">
              <input
                className="input text-lg tracking-[0.2em]"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </Field>
            <Button type="submit" variant="primary" busy={action.busy}>
              Sign in with code
            </Button>
          </form>
        </details>
        <div className="mt-3">
          <ErrorNote message={action.error} />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => void sendCode()} disabled={action.busy}>
            Send a new link
          </Button>
          <Button variant="ghost" onClick={() => setSentTo(null)}>
            Use a different email
          </Button>
        </div>
      </Centered>
    )
  }

  return (
    <Centered>
      <h1 className="text-[1.75rem]">Sign in</h1>
      <p className="mt-2 text-muted">Enter your email and Fyba OS will send you a sign-in link. No password to remember.</p>
      <form onSubmit={sendCode} className="mt-6 grid gap-4" noValidate>
        <Field label="Email">
          <input
            className="input"
            type="email"
            autoComplete="email"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoFocus
          />
        </Field>
        <ErrorNote message={action.error} />
        <Button type="submit" variant="primary" busy={action.busy}>
          Email me a sign-in link
        </Button>
      </form>
      <a href="/?demo#/today" className="mt-6 inline-block text-sm font-medium text-muted hover:text-ink">
        See a demo with sample data
      </a>
    </Centered>
  )
}

export function CreateLabel({ email, onCreated }: { email: string; onCreated: (orgId: string) => void }) {
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugEdited, setSlugEdited] = useState(false)
  const [currency, setCurrency] = useState('USD')
  const [timeZone, setTimeZone] = useState(deviceTimeZone)
  const action = useAction()
  const shortName = slugEdited ? slug : slugify(name)

  async function create(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) {
      action.setError('Give your label a name.')
      return
    }
    if (!isValidSlug(shortName)) {
      action.setError('The short name needs at least 2 characters: lower-case letters, numbers and dashes.')
      return
    }
    await action.run(async () => {
      const orgId = value<string>(
        await db().rpc('create_organization', {
          p_name: name.trim(),
          p_slug: shortName,
          p_base_currency: currency,
          p_home_timezone: timeZone,
        }),
      )
      onCreated(orgId)
    })
  }

  return (
    <Centered>
      <h1 className="text-[1.75rem]">Set up your label</h1>
      <p className="mt-2 text-muted">
        This is the home for your music business: your own releases, the artists you produce, mix or manage, and your team.
        You can rename it later.
      </p>
      <form onSubmit={create} className="mt-6 grid gap-4" noValidate>
        <Field label="Label name">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Fyba Records" autoFocus />
        </Field>
        <Field label="Short name" hint="Used in links. Lower-case letters, numbers and dashes. This one can't change later.">
          <input
            className="input"
            value={shortName}
            onChange={(e) => {
              setSlugEdited(true)
              setSlug(e.target.value.toLowerCase())
            }}
            autoCapitalize="none"
            spellCheck={false}
          />
        </Field>
        <Field label="Main currency" hint="For money you track later. Each deal can still use its own currency.">
          <select className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCY_CODES.map((code) => (
              <option key={code} value={code}>
                {code}, {currencyName(code)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Home time zone" hint="Used for scheduled jobs, like the daily check on new releases.">
          <select className="input" value={timeZone} onChange={(e) => setTimeZone(e.target.value)}>
            {timeZoneOptions(timeZone).map((zone) => (
              <option key={zone} value={zone}>
                {zone.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        </Field>
        <ErrorNote message={action.error} />
        <Button type="submit" variant="primary" busy={action.busy}>
          Create label
        </Button>
      </form>
      <p className="mt-8 text-sm text-muted">
        Joining someone else&rsquo;s label instead? Ask their admin to add <span className="text-ink">{email}</span>, then reload
        this page.
      </p>
      <div className="mt-3">
        <Button variant="ghost" onClick={() => void db().auth.signOut()}>
          Sign out
        </Button>
      </div>
    </Centered>
  )
}

// What a writer sees when they open their split sheet link. No sign-in: the
// token in the link is the key, and it only ever shows this one sheet.
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { PrintSheetButton, SplitSheetDocument } from '../components/SplitSheetDocument'
import { Button, Dot, ErrorNote, Field } from '../components/ui'
import { useAction, useLoad } from '../lib/hooks'
import { formatShare, type SignerView } from '../lib/splits'
import { db, value } from '../lib/supabase'

function Page({ from, children }: { from?: string | null; children: ReactNode }) {
  return (
    <div className="min-h-dvh px-4 pb-16 pt-[max(2rem,env(safe-area-inset-top))] md:px-8 md:pt-14">
      <main className="mx-auto w-full max-w-2xl">
        {from ? <p className="mb-6 text-[0.9375rem] font-semibold">{from}</p> : null}
        {children}
        <p className="mt-16 text-sm text-faint print:hidden">Sent with Fyba OS</p>
      </main>
    </div>
  )
}

export function SplitSignPage({ token }: { token: string }) {
  const view = useLoad<SignerView | null>(async () => value<SignerView | null>(await db().rpc('signer_sheet', { p_token: token })), token)
  const action = useAction()
  const [mode, setMode] = useState<'idle' | 'decline'>('idle')
  const [name, setName] = useState('')
  const [agreed, setAgreed] = useState(false)
  const [reason, setReason] = useState('')

  useEffect(() => {
    if (view.data) document.title = `Split sheet: ${view.data.sheet.snapshot.work.title}`
  }, [view.data])

  if (view.data === undefined) {
    return <Page>{view.error ? <ErrorNote message={view.error} /> : <p className="py-10 text-muted" role="status">Loading…</p>}</Page>
  }
  if (view.data === null) {
    return (
      <Page>
        <h1 className="text-[1.75rem]">This link doesn’t work</h1>
        <p className="mt-2 max-w-[56ch] text-muted">Ask whoever sent it for a new signing link.</p>
      </Page>
    )
  }

  const { sheet, me, signers } = view.data
  const open = sheet.status === 'out'

  async function sign(event: FormEvent) {
    event.preventDefault()
    if (!agreed) return action.setError('Tick the box to say the splits are right.')
    if (name.trim().length < 2) return action.setError('Type your full name to sign.')
    const done = await action.run(async () => {
      value(await db().rpc('sign_split_sheet', { p_token: token, p_name: name.trim() }))
    })
    if (done) view.reload()
  }

  async function decline(event: FormEvent) {
    event.preventDefault()
    if (!reason.trim()) return action.setError('Say what’s wrong so it can be fixed.')
    const done = await action.run(async () => {
      value(await db().rpc('decline_split_sheet', { p_token: token, p_reason: reason.trim() }))
    })
    if (done) {
      setMode('idle')
      view.reload()
    }
  }

  return (
    <Page from={sheet.snapshot.label}>
      <header>
        <h1 className="text-[1.75rem] leading-tight md:text-[2.25rem]">Split sheet for “{sheet.snapshot.work.title}”</h1>
        <p className="mt-2 text-muted">
          {sheet.status === 'void'
            ? 'This sheet was replaced or withdrawn. If you were sent a newer link, use that one.'
            : me.signed_at
              ? sheet.status === 'signed'
                ? 'Everyone has signed. Keep a copy for your records.'
                : 'You’ve signed. It’s complete once every writer signs.'
              : `For ${me.name}, at ${formatShare(me.share)}. Check the splits, then sign below.`}
        </p>
        {sheet.note ? <p className="mt-3 whitespace-pre-line rounded-lg bg-sunken px-3 py-2">{sheet.note}</p> : null}
      </header>

      <section className="mt-8 rounded-xl border border-line p-4 md:p-6">
        <SplitSheetDocument
          id="mine"
          snapshot={sheet.snapshot}
          fingerprint={sheet.fingerprint}
          sentAt={sheet.sent_at}
          signers={signers}
          voided={sheet.status === 'void'}
        />
      </section>
      <div className="mt-3">
        <PrintSheetButton id="mine" />
      </div>

      {me.signed_at ? (
        <p className="mt-6 flex items-center gap-2 text-ok">
          <Dot tone="green" /> You signed as “{me.signed_name}”.
        </p>
      ) : null}
      {me.declined_at && !me.signed_at ? (
        <div className="mt-6 rounded-lg bg-sunken px-3 py-2">
          <p className="text-sm font-medium">You said something’s wrong:</p>
          <p className="mt-1 whitespace-pre-line">{me.decline_reason}</p>
          <p className="mt-1 text-sm text-muted">You can still sign if it’s been sorted out.</p>
        </div>
      ) : null}

      {open && !me.signed_at && mode === 'idle' ? (
        <form onSubmit={sign} className="mt-6 grid gap-3 rounded-xl bg-sunken p-4 print:hidden">
          <p className="font-medium">Sign the split sheet</p>
          <label className="flex items-start gap-2 text-[0.9375rem]">
            <input type="checkbox" className="mt-1" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            These splits are right, and I agree to them as {me.name}.
          </label>
          <Field label="Your full legal name" hint="Typing your name here is your signature. The time and this device are recorded with it.">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={160} autoComplete="name" />
          </Field>
          <ErrorNote message={action.error} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" busy={action.busy}>
              Sign
            </Button>
            <Button variant="ghost" onClick={() => (action.setError(null), setMode('decline'))}>
              Something’s wrong
            </Button>
          </div>
        </form>
      ) : null}
      {open && !me.signed_at && mode === 'decline' ? (
        <form onSubmit={decline} className="mt-6 grid gap-3 rounded-xl bg-sunken p-4 print:hidden">
          <Field label="What’s wrong?" hint="Like “I wrote the hook too, I should be at 40%”. It goes to whoever sent the sheet.">
            <textarea className="input min-h-24" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />
          </Field>
          <ErrorNote message={action.error} />
          <div className="flex gap-2">
            <Button type="submit" variant="primary" busy={action.busy}>
              Send
            </Button>
            <Button variant="ghost" onClick={() => setMode('idle')}>
              Back
            </Button>
          </div>
        </form>
      ) : null}
    </Page>
  )
}

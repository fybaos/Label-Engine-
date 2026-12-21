// Phase 4, posting: accounts, the approval queue and the pause switch.
// Publishing itself waits for the accounts to be connected through each
// platform's official sign-in; until then approved posts are held.
import { useMemo, useState, type FormEvent } from 'react'
import { ArtistChip, Button, Dot, Empty, ErrorNote, Field, Loading, Note, PageHeader, SectionTitle } from '../components/ui'
import { useAction, useLoad } from '../lib/hooks'
import {
  ACCOUNT_COLUMNS,
  CAPTION_LIMITS,
  KIND_LABELS,
  MONETIZATION_LABELS,
  PLATFORM_NAMES,
  POST_COLUMNS,
  POST_STATUS_LABELS,
  captionLength,
  captionProblems,
  type AccountKind,
  type Monetization,
  type Post,
  type SocialAccount,
  type SocialPlatform,
} from '../lib/posting'
import { NotSetUp, callWorker, takeConnectNote, useConnectSetup } from '../lib/api'
import { PROVIDER_FOR, PROVIDER_SETUP, redirectUri, type ConnectProvider } from '../lib/connect'
import { managesArtist } from '../lib/roles'
import { formatWhen } from '../lib/studio'
import { db, ok, rows } from '../lib/supabase'
import { deviceTimeZone } from '../lib/time'
import { useWorkspace } from '../workspace'
import { QuickLinks } from '../components/QuickLinks'

interface PostsData {
  accounts: SocialAccount[]
  posts: Post[]
  paused: boolean
  crisis: boolean
}

const PLATFORMS = Object.keys(PLATFORM_NAMES) as SocialPlatform[]

export function PostsScreen() {
  const { org, me, myLinks, artists } = useWorkspace()
  const data = useLoad<PostsData>(async () => {
    const client = db()
    const [accounts, posts, controls] = await Promise.all([
      client.from('social_accounts').select(ACCOUNT_COLUMNS).eq('org_id', org.id).order('platform'),
      client.from('posts').select(POST_COLUMNS).eq('org_id', org.id).order('scheduled_at', { ascending: true, nullsFirst: true }).limit(500),
      client.from('org_controls').select('posting_paused, crisis_on').eq('org_id', org.id).maybeSingle(),
    ])
    const c = controls.data as { posting_paused: boolean; crisis_on: boolean } | null
    return { accounts: rows<SocialAccount>(accounts), posts: rows<Post>(posts), paused: c?.posting_paused ?? false, crisis: c?.crisis_on ?? false }
  }, org.id)
  const runs = me.role === 'label_admin' || artists.some((a) => managesArtist(me.role, a.id, myLinks))
  if (me.role === 'street_team' || me.role === 'collaborator') return <Empty title="Posting is for admins, managers and artists" />
  if (!data.data) return data.error ? <ErrorNote message={data.error} /> : <Loading />
  const d = data.data

  return (
    <div>
      <PageHeader title="Posts" />
      <QuickLinks label="Content tools" links={[{ href: '#/tools/plan', text: 'Plan posts for a release' }, { href: '#/memes', text: 'Make a meme' }, { href: '#/memes/ai', text: 'AI video' }]} />
      <PauseSwitch paused={d.paused} crisis={d.crisis} runs={runs} reload={data.reload} />
      <Accounts accounts={d.accounts} runs={runs} reload={data.reload} />
      {runs ? <Composer accounts={d.accounts} reload={data.reload} /> : null}
      <Queue posts={d.posts} accounts={d.accounts} runs={runs} reload={data.reload} />
    </div>
  )
}

function PauseSwitch({ paused, crisis, runs, reload }: { paused: boolean; crisis: boolean; runs: boolean; reload: () => void }) {
  const { org } = useWorkspace()
  const action = useAction()
  async function flip() {
    const done = await action.run(async () => {
      const r = await db().rpc('set_posting_paused', { p_org: org.id, p_paused: !paused })
      if (r.error) throw r.error
    })
    if (done) reload()
  }
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl bg-sunken px-4 py-3">
      <Dot tone={crisis || paused ? 'red' : 'green'} />
      <span className="flex-1 font-medium">{crisis ? 'Paused by crisis mode' : paused ? 'Posting paused' : 'Posting on'}</span>
      {runs && !crisis ? (
        <Button variant={paused ? 'primary' : 'quiet'} busy={action.busy} onClick={() => void flip()}>
          {paused ? 'Resume' : 'Pause all'}
        </Button>
      ) : null}
      <ErrorNote message={action.error} />
    </div>
  )
}

function Composer({ accounts, reload }: { accounts: SocialAccount[]; reload: () => void }) {
  const { org, me, myLinks, artists } = useWorkspace()
  const action = useAction()
  const mine = artists.filter((a) => managesArtist(me.role, a.id, myLinks))
  const [artistId, setArtistId] = useState(mine[0]?.id ?? '')
  const [caption, setCaption] = useState('')
  const [media, setMedia] = useState('')
  const [when, setWhen] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const choices = accounts.filter((a) => !a.artist_id || a.artist_id === artistId)
  const platforms = choices.filter((a) => picked.has(a.id)).map((a) => a.platform)
  const problems = captionProblems(caption, platforms)
  const tightest = platforms.length ? Math.min(...platforms.map((p) => CAPTION_LIMITS[p])) : null

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!caption.trim() && !media.trim()) return action.setError('Write something or add a video link.')
    if (media && !/^https:\/\/\S+$/.test(media.trim())) return action.setError('The video link should start with https://')
    const done = await action.run(async () =>
      ok(
        await db()
          .from('posts')
          .insert({
            org_id: org.id,
            artist_id: artistId || null,
            caption: caption.trim(),
            media_url: media.trim() || null,
            account_ids: [...picked].filter((id) => choices.some((c) => c.id === id)),
            scheduled_at: when ? new Date(when).toISOString() : null,
          }),
      ),
    )
    if (done) {
      setCaption('')
      setMedia('')
      setWhen('')
      setPicked(new Set())
      reload()
    }
  }

  return (
    <form onSubmit={save} className="mt-6 grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Artist">
          <select className="input" value={artistId} onChange={(e) => setArtistId(e.target.value)}>
            {me.role === 'label_admin' ? <option value="">The label</option> : null}
            {mine.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="When">
          <input className="input" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
        </Field>
      </div>
      <Field label="Caption" hint={tightest ? `${captionLength(caption)} / ${tightest}` : undefined}>
        <textarea className="input min-h-24" value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={5000} />
      </Field>
      {problems.length ? (
        <p className="text-sm text-danger">{problems.map((p) => `${PLATFORM_NAMES[p.platform]}: ${p.over} too long`).join(' · ')}</p>
      ) : null}
      <Field label="Video or image link" hint="A clip from the clip maker, uploaded where you keep media.">
        <input className="input" inputMode="url" value={media} onChange={(e) => setMedia(e.target.value)} maxLength={1000} placeholder="https://" />
      </Field>
      {choices.length ? (
        <div className="flex flex-wrap gap-2">
          {choices.map((a) => (
            <label key={a.id} className={`flex cursor-pointer items-center gap-2 rounded-full px-3 py-1.5 text-sm ${picked.has(a.id) ? 'bg-primary text-on-primary' : 'bg-sunken'}`}>
              <input
                type="checkbox"
                className="sr-only"
                checked={picked.has(a.id)}
                onChange={(e) => {
                  const next = new Set(picked)
                  if (e.target.checked) next.add(a.id)
                  else next.delete(a.id)
                  setPicked(next)
                }}
              />
              {PLATFORM_NAMES[a.platform]} @{a.handle}
            </label>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted">Add an account below first.</p>
      )}
      <ErrorNote message={action.error} />
      <div>
        <Button type="submit" variant="primary" busy={action.busy} disabled={problems.length > 0}>
          Save draft
        </Button>
      </div>
    </form>
  )
}

function Queue({ posts, accounts, runs, reload }: { posts: Post[]; accounts: SocialAccount[]; runs: boolean; reload: () => void }) {
  const { artistById } = useWorkspace()
  const action = useAction()
  const zone = useMemo(deviceTimeZone, [])
  const byId = new Map(accounts.map((a) => [a.id, a]))
  const groups: [string, Post[]][] = [
    ['Drafts', posts.filter((p) => p.status === 'draft')],
    ['Scheduled', posts.filter((p) => p.status === 'approved' || p.status === 'publishing')],
    ['Done', posts.filter((p) => p.status === 'posted' || p.status === 'failed' || p.status === 'cancelled').reverse()],
  ]
  async function call(fn: string, id: string) {
    const done = await action.run(async () => {
      const r = await db().rpc(fn, { p_post: id })
      if (r.error) throw r.error
    })
    if (done) reload()
  }
  async function remove(id: string) {
    const done = await action.run(async () => ok(await db().from('posts').delete().eq('id', id)))
    if (done) reload()
  }
  const anyConnected = accounts.some((a) => a.connection === 'connected')

  return (
    <>
      {groups.map(([title, list]) =>
        list.length ? (
          <section key={title} className="mt-10">
            <SectionTitle title={title} count={list.length} />
            <ul className="rows">
              {list.map((p) => {
                const artist = p.artist_id ? artistById.get(p.artist_id) : undefined
                return (
                  <li key={p.id} className="py-3">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      {artist ? <ArtistChip artist={artist} /> : null}
                      <span className="text-sm text-muted">{p.scheduled_at ? formatWhen(p.scheduled_at, zone) : 'No time'}</span>
                      <span className="text-sm text-muted">
                        {p.account_ids.map((id) => (byId.get(id) ? PLATFORM_NAMES[byId.get(id)!.platform] : '')).filter(Boolean).join(', ')}
                      </span>
                      <span className="ml-auto text-sm">{POST_STATUS_LABELS[p.status]}</span>
                    </div>
                    <p className="mt-1 line-clamp-3 whitespace-pre-wrap">{p.caption || p.media_url}</p>
                    {runs && p.status === 'draft' ? (
                      <div className="mt-2 flex gap-2">
                        <Button variant="primary" busy={action.busy} onClick={() => void call('approve_post', p.id)}>
                          Approve
                        </Button>
                        <Button variant="ghost" busy={action.busy} onClick={() => void remove(p.id)}>
                          Delete
                        </Button>
                      </div>
                    ) : null}
                    {runs && p.status === 'approved' ? (
                      <div className="mt-2 flex items-center gap-3">
                        <Button variant="ghost" busy={action.busy} onClick={() => void call('unapprove_post', p.id)}>
                          Back to draft
                        </Button>
                        {!anyConnected ? <span className="text-xs text-faint">Waits until its account is connected</span> : null}
                      </div>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          </section>
        ) : null,
      )}
      <ErrorNote message={action.error} />
    </>
  )
}

function Accounts({ accounts, runs, reload }: { accounts: SocialAccount[]; runs: boolean; reload: () => void }) {
  const { org, me, myLinks, artists, artistById } = useWorkspace()
  const action = useAction()
  const setup = useConnectSetup()
  const [note] = useState(takeConnectNote)
  const [needsSetup, setNeedsSetup] = useState<ConnectProvider | null>(null)
  const mine = artists.filter((a) => managesArtist(me.role, a.id, myLinks))
  const [platform, setPlatform] = useState<SocialPlatform>('instagram')
  const [kind, setKind] = useState<AccountKind>('own')
  const [handle, setHandle] = useState('')
  const [artistId, setArtistId] = useState(me.role === 'label_admin' ? '' : (mine[0]?.id ?? ''))

  async function add(event: FormEvent) {
    event.preventDefault()
    if (!handle.trim()) return action.setError('Add the handle.')
    const done = await action.run(async () =>
      ok(await db().from('social_accounts').insert({ org_id: org.id, artist_id: artistId || null, platform, kind, handle: handle.trim().replace(/^@/, '') })),
    )
    if (done) {
      setHandle('')
      reload()
    }
  }
  async function remove(id: string) {
    const done = await action.run(async () => ok(await db().from('social_accounts').delete().eq('id', id)))
    if (done) reload()
  }
  async function change(id: string, patch: Partial<Pick<SocialAccount, 'kind' | 'monetization'>>) {
    const done = await action.run(async () => ok(await db().from('social_accounts').update(patch).eq('id', id)))
    if (done) reload()
  }
  async function connect(account: SocialAccount) {
    const provider = PROVIDER_FOR[account.platform]
    if (!provider) return
    setNeedsSetup(null)
    await action.run(async () => {
      try {
        const { url } = await callWorker<{ url: string }>('/api/connect/start', { account: account.id })
        window.location.assign(url)
      } catch (error) {
        if (error instanceof NotSetUp) setNeedsSetup(provider)
        else throw error
      }
    })
  }
  async function disconnect(id: string) {
    const done = await action.run(async () => ok(await db().rpc('disconnect_account', { p_account: id })))
    if (done) reload()
  }

  return (
    <section className="mb-10 mt-8">
      <SectionTitle title="Accounts" count={accounts.length} />
      {note ? (
        note.ok ? (
          <Note>{PLATFORM_NAMES[note.platform as SocialPlatform] ?? 'The account'} is connected.</Note>
        ) : (
          <ErrorNote message={`${PLATFORM_NAMES[note.platform as SocialPlatform] ?? 'The account'} didn’t connect${note.why ? `: ${note.why}` : '.'}`} />
        )
      ) : null}
      {accounts.length ? (
        <ul className="rows">
          {accounts.map((a) => {
            const artist = a.artist_id ? artistById.get(a.artist_id) : undefined
            const provider = PROVIDER_FOR[a.platform]
            const connected = a.connection === 'connected'
            const canRun = runs && (me.role === 'label_admin' || (a.artist_id ? managesArtist(me.role, a.artist_id, myLinks) : false))
            return (
              <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{PLATFORM_NAMES[a.platform]}</span> <span className="text-muted">@{a.handle}</span>
                  <span className="block text-sm text-muted">
                    {KIND_LABELS[a.kind]}
                    {artist ? ` · ${artist.name}` : ''}
                    {connected && a.external_name ? ` · signed in as ${a.external_name}` : ''}
                  </span>
                </span>
                {canRun ? (
                  <select
                    className="input w-auto py-1 text-sm"
                    aria-label="Monetization"
                    value={a.monetization}
                    onChange={(e) => void change(a.id, { monetization: e.target.value as Monetization })}
                  >
                    {(Object.keys(MONETIZATION_LABELS) as Monetization[]).map((m) => (
                      <option key={m} value={m}>
                        {MONETIZATION_LABELS[m]}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-sm text-muted">{MONETIZATION_LABELS[a.monetization]}</span>
                )}
                <span className="flex items-center gap-2 text-sm text-muted">
                  <Dot tone={connected ? 'green' : a.connection === 'needs_attention' ? 'red' : 'none'} />
                  {connected ? 'Connected' : a.connection === 'needs_attention' ? 'Sign in again' : provider ? 'Not connected' : 'Post from your phone'}
                </span>
                {canRun && provider ? (
                  connected ? (
                    <Button variant="ghost" busy={action.busy} onClick={() => void disconnect(a.id)}>
                      Disconnect
                    </Button>
                  ) : (
                    <Button variant="primary" busy={action.busy} onClick={() => void connect(a)}>
                      {a.connection === 'needs_attention' ? 'Reconnect' : `Connect`}
                    </Button>
                  )
                ) : null}
                {canRun ? (
                  <Button variant="ghost" busy={action.busy} onClick={() => void remove(a.id)}>
                    Remove
                  </Button>
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : null}
      {needsSetup ? <SetupSheet provider={needsSetup} onClose={() => setNeedsSetup(null)} /> : null}
      {runs ? (
        <form onSubmit={add} className="mt-3 grid gap-3 sm:grid-cols-[9rem_9rem_1fr_1fr_auto] sm:items-end">
          <Field label="Platform">
            <select className="input" value={platform} onChange={(e) => setPlatform(e.target.value as SocialPlatform)}>
              {PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {PLATFORM_NAMES[p]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Kind">
            <select className="input" value={kind} onChange={(e) => setKind(e.target.value as AccountKind)}>
              {(Object.keys(KIND_LABELS) as AccountKind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Handle">
            <input className="input" value={handle} onChange={(e) => setHandle(e.target.value)} maxLength={80} placeholder="@" />
          </Field>
          <Field label="Whose">
            <select className="input" value={artistId} onChange={(e) => setArtistId(e.target.value)}>
              {me.role === 'label_admin' ? <option value="">The label</option> : null}
              {mine.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          <Button type="submit" variant="quiet" busy={action.busy}>
            Add
          </Button>
        </form>
      ) : null}
      <ErrorNote message={action.error} />
      <p className="mt-3 text-xs text-faint">
        {Object.values(setup.platforms).some(Boolean)
          ? 'Connect opens each platform’s own sign-in. Fyba OS never sees or keeps a password.'
          : 'Connect opens each platform’s own sign-in once its app is set up. Fyba OS never sees or keeps a password.'}
      </p>
    </section>
  )
}

function SetupSheet({ provider, onClose }: { provider: ConnectProvider; onClose: () => void }) {
  const info = PROVIDER_SETUP[provider]
  const origin = window.location.origin
  const platforms = (Object.keys(PROVIDER_FOR) as SocialPlatform[]).filter((p) => PROVIDER_FOR[p] === provider)
  return (
    <div className="mt-4 rounded-xl border border-line p-4 text-sm">
      <p className="font-medium">{info.name} needs a one-time setup</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted">
        <li>Make an app at {info.where}.</li>
        <li>
          Add this sign-in return address:{' '}
          {platforms.map((p) => (
            <code key={p} className="block break-all text-ink">
              {redirectUri(origin, p)}
            </code>
          ))}
        </li>
        <li>
          In Cloudflare, add the app’s keys to the fyba-os Worker as secrets: <code className="text-ink">{info.secrets.join(', ')}</code>, plus{' '}
          <code className="text-ink">TOKEN_KEY</code> once (any long random text).
        </li>
      </ol>
      <Button variant="ghost" className="mt-2" onClick={onClose}>
        Close
      </Button>
    </div>
  )
}

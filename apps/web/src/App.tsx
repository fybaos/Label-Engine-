import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { ChevronRight, Disc3, Flag, House, Laugh, MessageCircle, Send, Headphones, ListChecks, Menu, Wrench, MicVocal, Radio, Settings, ShieldAlert, Ticket, Users, Wallet, type LucideIcon } from 'lucide-react'
import { isStaleBuildError, reloadForNewVersion } from './lib/staleBuild'
import { Loading, Wordmark } from './components/ui'
import { useLoad, useRoute, type Route } from './lib/hooks'
import { canSeeMoney, canSeeStudio } from './lib/roles'
import { isDemo } from './demo/demo'
import { db, rows, supabase } from './lib/supabase'
import type { Membership, Organization } from './lib/types'
import { ArtistsScreen } from './screens/Artists'
import { CreateLabel, FullPageError, SetupNeeded, SignIn, Splash } from './screens/Entry'
import { SettingsScreen } from './screens/Settings'
import { TeamScreen } from './screens/Team'
import { TodayScreen } from './screens/Today'
import { HomeScreen } from './screens/Home'
import { loadOrgData, useWorkspace, WorkspaceProvider, type WorkspaceValue } from './workspace'

// Bigger screens load when first opened, so the app (and a client's link) starts fast.
const CatalogScreen = lazy(() => import('./screens/Catalog').then((m) => ({ default: m.CatalogScreen })))
const MoneyScreen = lazy(() => import('./screens/Money').then((m) => ({ default: m.MoneyScreen })))
const ShowsScreen = lazy(() => import('./screens/Shows').then((m) => ({ default: m.ShowsScreen })))
const StudioScreen = lazy(() => import('./screens/Studio').then((m) => ({ default: m.StudioScreen })))
const ClientLinkPage = lazy(() => import('./screens/ClientLink').then((m) => ({ default: m.ClientLinkPage })))
const PackDownloadPage = lazy(() => import('./screens/Public').then((m) => ({ default: m.PackDownloadPage })))
const EventSignUpPage = lazy(() => import('./screens/Public').then((m) => ({ default: m.EventSignUpPage })))
const PostsScreen = lazy(() => import('./screens/Posts').then((m) => ({ default: m.PostsScreen })))
const AiVideoScreen = lazy(() => import('./screens/AiVideo').then((m) => ({ default: m.AiVideoScreen })))
const MemesScreen = lazy(() => import('./screens/Memes').then((m) => ({ default: m.MemesScreen })))
const MissionsScreen = lazy(() => import('./screens/Missions').then((m) => ({ default: m.MissionsScreen })))
const ProtectScreen = lazy(() => import('./screens/Protect').then((m) => ({ default: m.ProtectScreen })))
const NetworkScreen = lazy(() => import('./screens/Network').then((m) => ({ default: m.NetworkScreen })))
const ToolsScreen = lazy(() => import('./screens/Tools').then((m) => ({ default: m.ToolsScreen })))
const AskScreen = lazy(() => import('./screens/Ask').then((m) => ({ default: m.AskScreen })))
const SplitSignPage = lazy(() => import('./screens/SplitSign').then((m) => ({ default: m.SplitSignPage })))

const ORG_KEY = 'fyba-os.current-label'

function readStoredOrg(): string | null {
  try {
    return window.localStorage.getItem(ORG_KEY)
  } catch {
    return null
  }
}

function storeOrg(orgId: string) {
  try {
    window.localStorage.setItem(ORG_KEY, orgId)
  } catch {
    // Private browsing: the app still works, it just won't remember the label.
  }
}

const UUID = '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\\b'

type PublicKind = 'client' | 'sign' | 'pack' | 'event'
const PUBLIC_KINDS: Record<string, PublicKind> = { c: 'client', s: 'sign', p: 'pack', e: 'event' }

/** Links that open without signing in: a client's job (#/c/), a split sheet (#/s/), a DJ pack (#/p/), an event sign-up (#/e/). */
function readPublicLink(): { kind: PublicKind; token: string } | null {
  const match = new RegExp(`^#/(c|s|p|e)/${UUID}`, 'i').exec(window.location.hash)
  if (!match?.[1] || !match[2]) return null
  return { kind: PUBLIC_KINDS[match[1].toLowerCase()]!, token: match[2] }
}

export default function App() {
  const [link, setLink] = useState(readPublicLink)
  useEffect(() => {
    const onChange = () => setLink(readPublicLink())
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  if (!supabase) return <SetupNeeded />
  if (link) {
    return (
      <Suspense fallback={<Splash />}>
        {link.kind === 'client' ? (
          <ClientLinkPage key={link.token} token={link.token} />
        ) : link.kind === 'pack' ? (
          <PackDownloadPage key={link.token} token={link.token} />
        ) : link.kind === 'event' ? (
          <EventSignUpPage key={link.token} token={link.token} />
        ) : (
          <SplitSignPage key={link.token} token={link.token} />
        )}
      </Suspense>
    )
  }
  return <AuthGate />
}

function AuthGate() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)

  useEffect(() => {
    const client = db()
    void client.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = client.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => data.subscription.unsubscribe()
  }, [])

  if (session === undefined) return <Splash />
  if (!session) return <SignIn />
  return <Labels key={session.user.id} userId={session.user.id} email={session.user.email ?? ''} />
}

function Labels({ userId, email }: { userId: string; email: string }) {
  const [selected, setSelected] = useState<string | null>(readStoredOrg)
  const labels = useLoad(async () => {
    const client = db()
    const [orgs, memberships] = await Promise.all([
      client.from('organizations').select('id, name, slug, base_currency, home_timezone, created_at').order('name'),
      client.from('memberships').select('org_id, user_id, role').eq('user_id', userId),
    ])
    return { orgs: rows<Organization>(orgs), memberships: rows<Membership>(memberships) }
  }, userId)

  const choose = useCallback((orgId: string) => {
    storeOrg(orgId)
    setSelected(orgId)
  }, [])

  if (!labels.data) {
    return labels.error ? <FullPageError message={labels.error} onRetry={labels.reload} /> : <Splash />
  }

  const { orgs, memberships } = labels.data
  if (!orgs.length) {
    return (
      <CreateLabel
        email={email}
        onCreated={(orgId) => {
          choose(orgId)
          labels.reload()
        }}
      />
    )
  }

  const org = orgs.find((o) => o.id === selected) ?? orgs[0]!
  const role = memberships.find((m) => m.org_id === org.id)?.role
  if (!role) return <FullPageError message="Your access to this label changed. Try again." onRetry={labels.reload} />

  return (
    <OrgWorkspace
      key={org.id}
      org={org}
      orgs={orgs}
      me={{ id: userId, email, role }}
      reloadOrgs={labels.reload}
      switchOrg={choose}
    />
  )
}

function OrgWorkspace({
  org,
  orgs,
  me,
  reloadOrgs,
  switchOrg,
}: Pick<WorkspaceValue, 'org' | 'orgs' | 'me' | 'reloadOrgs' | 'switchOrg'>) {
  const data = useLoad(() => loadOrgData(org.id), org.id)

  const value = useMemo<WorkspaceValue | null>(() => {
    if (!data.data) return null
    const { members, artists, links } = data.data
    const names = new Map(members.map((m) => [m.user_id, m.name]))
    return {
      org,
      orgs,
      me,
      members,
      artists,
      links,
      myLinks: links.filter((l) => l.user_id === me.id),
      reload: data.reload,
      reloadOrgs,
      switchOrg,
      memberName: (userId) => (userId ? (names.get(userId) ?? 'Someone who left') : 'Nobody'),
      artistById: new Map(artists.map((a) => [a.id, a])),
    }
  }, [data.data, data.reload, org, orgs, me, reloadOrgs, switchOrg])

  if (!value) {
    return data.error ? <FullPageError message={data.error} onRetry={data.reload} /> : <Splash />
  }

  return (
    <WorkspaceProvider value={value}>
      <Shell />
    </WorkspaceProvider>
  )
}

interface NavItem {
  route: Route
  label: string
  icon: LucideIcon
}

const HOME: NavItem = { route: 'home', label: 'Home', icon: House }
const ASK: NavItem = { route: 'ask', label: 'Ask', icon: MessageCircle }
const TOOLS: NavItem = { route: 'tools', label: 'Tools', icon: Wrench }
const TODAY: NavItem = { route: 'today', label: 'Tasks', icon: ListChecks }
const STUDIO: NavItem = { route: 'studio', label: 'Studio', icon: Headphones }
const CATALOG: NavItem = { route: 'catalog', label: 'Songs', icon: Disc3 }
const SHOWS: NavItem = { route: 'shows', label: 'Shows', icon: Ticket }
const NETWORK: NavItem = { route: 'network', label: 'Network', icon: Radio }
const PROTECT: NavItem = { route: 'protect', label: 'Protect', icon: ShieldAlert }
const POSTS: NavItem = { route: 'posts', label: 'Content', icon: Send }
const MEMES: NavItem = { route: 'memes', label: 'Memes', icon: Laugh }
const MISSIONS: NavItem = { route: 'missions', label: 'Missions', icon: Flag }
const MORE: NavItem = { route: 'more', label: 'More', icon: Menu }
const MONEY: NavItem = { route: 'money', label: 'Money', icon: Wallet }
const ARTISTS: NavItem = { route: 'artists', label: 'Artists', icon: MicVocal }
const TEAM: NavItem = { route: 'team', label: 'Team', icon: Users }
const SETTINGS: NavItem = { route: 'settings', label: 'Settings', icon: Settings }

/** The sidebar has the main places first, then the rest of the work; the phone tab bar keeps four and puts the rest under More. */
function navFor(role: Membership['role']): { main: NavItem[]; work: NavItem[]; side: NavItem[]; tabs: NavItem[] } {
  const posting = role === 'street_team' || role === 'collaborator' ? [] : [POSTS]
  const money = canSeeMoney(role) ? [MONEY] : []
  const network = role === 'label_admin' || role === 'artist_manager' || role === 'compliance_legal' ? [NETWORK, PROTECT] : []
  const main = [HOME, CATALOG, ...posting, MEMES, ASK, TOOLS, ...money]
  const work = [TODAY, ...(canSeeStudio(role) ? [STUDIO] : []), ...(canSeeMoney(role) ? [SHOWS] : []), MISSIONS, ...network, ARTISTS, TEAM, SETTINGS]
  const tabs = [HOME, CATALOG, posting.length ? POSTS : MEMES, ASK, MORE]
  return { main, work, side: [...main, ...work], tabs }
}

/** A strip across every screen while the label's crisis switch is on. */
/** At ?demo, a strip that says this is sample data. */
function DemoStrip() {
  if (!isDemo()) return null
  return (
    <div className="mb-6 flex items-center justify-between gap-3 rounded-xl bg-sunken px-4 py-2.5 text-sm">
      <span className="font-medium">Demo with sample data. Nothing is saved.</span>
      <a href="/" className="text-muted hover:text-ink">
        Leave
      </a>
    </div>
  )
}

function CrisisBanner({ orgId }: { orgId: string }) {
  const controls = useLoad(
    async () =>
      (await db().from('org_controls').select('crisis_on, crisis_reason').eq('org_id', orgId).maybeSingle()).data as {
        crisis_on: boolean
        crisis_reason: string | null
      } | null,
    `crisis:${orgId}`,
  )
  if (!controls.data?.crisis_on) return null
  return (
    <a href="#/protect" className="mb-6 flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium" style={{ background: 'color-mix(in oklab, var(--dot-red) 16%, transparent)' }}>
      <span className="dot" style={{ background: 'var(--dot-red)' }} aria-hidden="true" />
      Crisis mode{controls.data.crisis_reason ? `: ${controls.data.crisis_reason}` : ''}. Everything going out is paused.
    </a>
  )
}

/** Phone only: everything that isn't on the tab bar. */
function MoreScreen({ items }: { items: NavItem[] }) {
  return (
    <div>
      <h1 className="mb-6 text-[1.75rem]">More</h1>
      <ul className="rows">
        {items.map(({ route, label, icon: Icon }) => (
          <li key={route}>
            <a href={`#/${route}`} className="flex items-center gap-3 py-3.5 font-medium">
              <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
              <span className="flex-1">{label}</span>
              <ChevronRight size={18} className="text-faint" aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}

function LabelSwitcher({ value }: { value: WorkspaceValue }) {
  if (value.orgs.length < 2) {
    return <span className="truncate text-sm font-medium text-muted">{value.org.name}</span>
  }
  return (
    <select
      className="input input-sm w-auto max-w-[12rem]"
      value={value.org.id}
      onChange={(e) => value.switchOrg(e.target.value)}
      aria-label="Label"
    >
      {value.orgs.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  )
}

/** Keeps one broken screen from blanking the whole app, and says what went wrong. */
class ScreenBoundary extends Component<{ children: ReactNode; resetKey: string }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error) {
    // A screen file from an older build: load the new build instead of showing an error.
    if (isStaleBuildError(error)) reloadForNewVersion()
  }
  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null })
  }
  render() {
    if (!this.state.error) return this.props.children
    if (isStaleBuildError(this.state.error)) {
      return (
        <div className="card p-5">
          <p className="font-semibold">Fyba OS was updated.</p>
          <p className="mt-1 text-sm text-muted">Reload to get the new version.</p>
          <button type="button" className="btn btn-primary mt-3" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      )
    }
    return (
      <div className="card p-5">
        <p className="font-semibold">This screen hit a problem.</p>
        <p className="mt-1 text-sm text-muted">{this.state.error.message}</p>
        <button type="button" className="btn btn-quiet mt-3" onClick={() => window.location.reload()}>
          Reload
        </button>
      </div>
    )
  }
}

function SideLink({ item, current }: { item: NavItem; current: Route }) {
  const { route: r, label, icon: Icon } = item
  return (
    <a
      href={`#/${r}`}
      aria-current={current === r ? 'page' : undefined}
      className={`flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[0.9375rem] font-medium ${
        current === r ? 'bg-hover text-ink' : 'text-muted hover:bg-hover hover:text-ink'
      }`}
    >
      <Icon size={18} strokeWidth={1.75} className={current === r ? 'text-accent' : undefined} aria-hidden="true" />
      {label}
    </a>
  )
}

function Shell() {
  const { route, params } = useRoute()
  const workspace = useWorkspace()
  const nav = navFor(workspace.me.role)
  const tabRoute: Route = nav.tabs.some((t) => t.route === route) ? route : 'more'

  useEffect(() => {
    const label = nav.side.find((n) => n.route === route)?.label ?? (route === 'more' ? 'More' : 'Home')
    document.title = `${label} – Fyba OS`
    window.scrollTo({ top: 0 })
  }, [route, params[0]])

  const screen =
    route === 'studio' ? (
      <StudioScreen params={params} />
    ) : route === 'catalog' ? (
      <CatalogScreen params={params} />
    ) : route === 'shows' ? (
      <ShowsScreen params={params} />
    ) : route === 'money' ? (
      <MoneyScreen params={params} />
    ) : route === 'network' ? (
      <NetworkScreen params={params} />
    ) : route === 'protect' ? (
      <ProtectScreen params={params} />
    ) : route === 'posts' ? (
      <PostsScreen />
    ) : route === 'memes' ? (
      params[0] === 'ai' ? <AiVideoScreen /> : <MemesScreen />
    ) : route === 'missions' ? (
      <MissionsScreen />
    ) : route === 'more' ? (
      <MoreScreen items={nav.side.filter((n) => !nav.tabs.some((t) => t.route === n.route))} />
    ) : route === 'artists' ? (
      <ArtistsScreen />
    ) : route === 'team' ? (
      <TeamScreen />
    ) : route === 'settings' ? (
      <SettingsScreen />
    ) : route === 'ask' ? (
      <AskScreen params={params} />
    ) : route === 'tools' ? (
      <ToolsScreen params={params} />
    ) : route === 'today' ? (
      <TodayScreen />
    ) : (
      <HomeScreen />
    )

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_1fr]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-on-primary"
      >
        Skip to content
      </a>

      {/* Desktop: a narrow channel strip down the left. */}
      <aside className="sticky top-0 hidden h-dvh flex-col gap-5 overflow-y-auto border-r border-line bg-sunken px-3 py-5 md:flex">
        <div className="px-2">
          <Wordmark />
        </div>
        <div className="px-2">
          <LabelSwitcher value={workspace} />
        </div>
        <nav aria-label="Main" className="grid gap-0.5">
          {nav.main.map((item) => (
            <SideLink key={item.route} item={item} current={route} />
          ))}
          <p className="mb-1 mt-5 px-2.5 text-[0.7rem] font-semibold uppercase tracking-[0.12em] text-faint">Work</p>
          {nav.work.map((item) => (
            <SideLink key={item.route} item={item} current={route} />
          ))}
        </nav>
        <p className="mt-auto truncate px-2 text-xs text-faint">{workspace.me.email}</p>
      </aside>

      {/* Phone: slim header on top, tab bar at the bottom. */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-line bg-bg/90 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur md:hidden">
        <Wordmark />
        <LabelSwitcher value={workspace} />
      </header>

      <main id="main" className="px-4 pb-32 pt-6 md:px-12 md:pb-16 md:pt-12">
        <div className={`mx-auto w-full ${route === 'home' ? 'max-w-6xl' : route === 'tools' ? 'max-w-5xl' : 'max-w-3xl'}`}>
          <DemoStrip />
          <CrisisBanner orgId={workspace.org.id} />
          <ScreenBoundary resetKey={`${route}/${params.join('/')}`}>
            <Suspense fallback={<Loading />}>{screen}</Suspense>
          </ScreenBoundary>
        </div>
      </main>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-line bg-bg/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        {nav.tabs.map(({ route: r, label, icon: Icon }) => (
          <a
            key={r}
            href={`#/${r}`}
            onClick={(e) => {
              // Tapping the tab you're on jumps back to the top, like native apps.
              if (tabRoute === r && route === r) {
                e.preventDefault()
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }
            }}
            aria-current={tabRoute === r ? 'page' : undefined}
            className={`flex flex-col items-center gap-1 pb-2 pt-2.5 text-[0.6875rem] font-medium ${tabRoute === r ? 'text-accent' : 'text-faint'}`}
          >
            <Icon size={22} strokeWidth={tabRoute === r ? 2.1 : 1.75} aria-hidden="true" />
            {label}
          </a>
        ))}
      </nav>
    </div>
  )
}


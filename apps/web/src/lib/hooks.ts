import { useCallback, useEffect, useRef, useState } from 'react'
import { friendlyError } from './text'

export interface Loaded<T> {
  data: T | undefined
  error: string | null
  loading: boolean
  reload: () => void
}

/** Runs `load` when `key` changes; keeps the last good data while reloading. */
export function useLoad<T>(load: () => Promise<T>, key: string): Loaded<T> {
  const [data, setData] = useState<T | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [version, setVersion] = useState(0)
  const loader = useRef(load)
  loader.current = load

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    loader
      .current()
      .then((result) => {
        if (cancelled) return
        setData(result)
        setError(null)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(friendlyError(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [key, version])

  // Loading flips on in the same render as the change that asked for fresh
  // data, so a screen never briefly treats "not loaded yet" as "not there".
  const reload = useCallback(() => {
    setLoading(true)
    setVersion((v) => v + 1)
  }, [])
  return { data, error, loading, reload }
}

/** Wraps an async action with busy and error state for a button or form. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = useCallback(async (action: () => Promise<void>): Promise<boolean> => {
    setBusy(true)
    setError(null)
    try {
      await action()
      return true
    } catch (err) {
      setError(friendlyError(err))
      return false
    } finally {
      setBusy(false)
    }
  }, [])
  return { busy, error, setError, run }
}

export type Route = 'home' | 'ask' | 'tools' | 'today' | 'studio' | 'catalog' | 'shows' | 'money' | 'network' | 'protect' | 'posts' | 'memes' | 'missions' | 'artists' | 'team' | 'settings' | 'more'
const ROUTES: readonly Route[] = ['home', 'ask', 'tools', 'today', 'studio', 'catalog', 'shows', 'money', 'network', 'protect', 'posts', 'memes', 'missions', 'artists', 'team', 'settings', 'more']

function readRoute(): { route: Route; params: string[] } {
  const parts = window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean)
  const head = parts[0] ?? ''
  return (ROUTES as readonly string[]).includes(head)
    ? { route: head as Route, params: parts.slice(1).map(decodeURIComponent) }
    : { route: 'home', params: [] }
}

/** Tiny hash router: #/today, #/catalog, #/catalog/<release id>, #/artists … */
export function useRoute(): { route: Route; params: string[]; go: (path: string) => void } {
  const [state, setState] = useState(readRoute)
  useEffect(() => {
    const onChange = () => setState(readRoute())
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  const go = useCallback((path: string) => {
    window.location.hash = path.startsWith('/') ? path : `/${path}`
  }, [])
  return { ...state, go }
}

/** The current time, refreshed every minute so "overdue" stays honest. */
export function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), intervalMs)
    return () => window.clearInterval(timer)
  }, [intervalMs])
  return now
}

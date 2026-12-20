// Calls to the Fyba OS worker (account sign-ins, email blasts), made as the
// signed-in person so the database's own rules decide what they may do.
import { useEffect, useState } from 'react'
import type { ConnectSetup } from './connect'
import { isDemo } from '../demo/demo'
import { db } from './supabase'

export class NotSetUp extends Error {
  constructor() {
    super('not_set_up')
  }
}

export async function callWorker<T>(path: string, body: unknown): Promise<T> {
  if (isDemo()) {
    if (path === '/api/connect/start') throw new NotSetUp()
    throw new Error('This is the demo, so nothing is sent.')
  }
  const { data } = await db().auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Sign in again first.')
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  })
  const answer = (await response.json().catch(() => ({}))) as T & { error?: string }
  if (answer.error === 'not_set_up') throw new NotSetUp()
  if (!response.ok) throw new Error(answer.error ?? 'That didn’t work. Try again.')
  return answer
}

const EMPTY: ConnectSetup = {
  platforms: { instagram: false, facebook: false, youtube: false, x: false, tiktok: false, discord: false, whatsapp_channel: false },
  email: false,
}

/** Which platforms (and email) the label has set up. Unknown means not yet. */
export function useConnectSetup(): ConnectSetup {
  const [setup, setSetup] = useState<ConnectSetup>(EMPTY)
  useEffect(() => {
    if (isDemo()) return
    let live = true
    fetch('/api/connect/setup')
      .then((r) => (r.ok ? (r.json() as Promise<ConnectSetup>) : EMPTY))
      .then((s) => {
        if (live && s && typeof s === 'object' && 'platforms' in s) setSetup(s)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])
  return setup
}

/** A note left in the address after a sign-in (?connected= or ?connect_error=), read once. */
export function takeConnectNote(): { ok: boolean; platform: string; why: string } | null {
  const params = new URLSearchParams(window.location.search)
  const connected = params.get('connected')
  const failed = params.get('connect_error')
  if (!connected && !failed) return null
  const why = params.get('why') ?? ''
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`)
  return { ok: Boolean(connected), platform: connected ?? failed ?? '', why }
}

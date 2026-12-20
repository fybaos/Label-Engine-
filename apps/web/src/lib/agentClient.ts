// Talking to Ask Fyba's helpers through the worker, as the signed-in person.
import { useEffect, useState } from 'react'
import { isDemo } from '../demo/demo'
import type { AgentKind } from './agents'
import { NotSetUp } from './api'
import { db } from './supabase'

export type AgentSetup = 'checking' | 'ready' | 'off'

/** Whether the label has added a Claude API key. */
export function useAgentSetup(): AgentSetup {
  const [setup, setSetup] = useState<AgentSetup>(isDemo() ? 'off' : 'checking')
  useEffect(() => {
    if (isDemo()) return
    let live = true
    fetch('/api/agent/setup')
      .then((r) => (r.ok ? (r.json() as Promise<{ ready?: boolean }>) : { ready: false }))
      .then((s) => live && setSetup(s.ready ? 'ready' : 'off'))
      .catch(() => live && setSetup('off'))
    return () => {
      live = false
    }
  }, [])
  return setup
}

export interface Turn {
  role: 'user' | 'assistant'
  content: string
}

/** Reads `data: {...}` lines from a server-sent event stream. */
export function parseEvents(buffer: string): { events: unknown[]; rest: string } {
  const events: unknown[] = []
  const parts = buffer.split('\n\n')
  const rest = parts.pop() ?? ''
  for (const part of parts) {
    for (const line of part.split('\n')) {
      if (!line.startsWith('data: ')) continue
      try {
        events.push(JSON.parse(line.slice(6)))
      } catch {
        // a broken line; skip it
      }
    }
  }
  return { events, rest }
}

/** Asks a helper and streams the answer into `onText`. Resolves with the whole answer. */
export async function askAgent(
  agent: AgentKind,
  messages: Turn[],
  context: string,
  onText: (soFar: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  if (isDemo()) throw new NotSetUp()
  const { data } = await db().auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Sign in again first.')
  const response = await fetch('/api/agent', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ agent, messages, context }),
    signal,
  })
  if (!response.ok || !response.body) {
    const answer = (await response.json().catch(() => ({}))) as { error?: string }
    if (answer.error === 'not_set_up') throw new NotSetUp()
    throw new Error(answer.error ?? 'That didn’t work. Try again.')
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  let text = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    const { events, rest } = parseEvents(buffer + value)
    buffer = rest
    for (const event of events as { text?: string; error?: string; done?: boolean }[]) {
      if (event.error) throw new Error(event.error)
      if (event.text) {
        text += event.text
        onText(text)
      }
    }
  }
  return text
}

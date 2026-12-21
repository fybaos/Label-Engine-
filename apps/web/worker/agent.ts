// Fyba OS's AI agents, run on the label's own Claude API key (the worker
// secret ANTHROPIC_API_KEY, billed per use to whoever owns the key).
//   GET  /api/agent/setup   { ready } — is a key set? (never the key)
//   POST /api/agent         { agent, messages, context } with the person's session.
//                           Answers a stream of server-sent events:
//                           data: {"text": "..."} … then data: {"done": true}
//                           or data: {"error": "..."}
// Only signed-in members of a label may ask. Nothing here posts, sends or pays.
import Anthropic from '@anthropic-ai/sdk'
import { agentSystem, isAgentKind, MAX_TURNS, MAX_TURN_CHARS, MAX_CONTEXT_CHARS, type AgentKind } from '../src/lib/agents'

export interface AgentEnv {
  SUPABASE_URL: string
  SUPABASE_PUBLISHABLE_KEY: string
  ANTHROPIC_API_KEY?: string
}

const MODEL = 'claude-opus-5-5'

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  })
}

export function bearerOf(request: Request): string | null {
  const match = /^Bearer\s+([A-Za-z0-9._~+/=-]{20,4000})$/.exec(request.headers.get('authorization') ?? '')
  return match?.[1] ?? null
}

/** True when the token belongs to someone who is a member of at least one label. */
export async function isMember(env: AgentEnv, token: string): Promise<boolean> {
  const base = env.SUPABASE_URL.replace(/\/$/, '')
  const headers = { apikey: env.SUPABASE_PUBLISHABLE_KEY, authorization: `Bearer ${token}`, accept: 'application/json' }
  const user = await fetch(`${base}/auth/v1/user`, { headers })
  if (!user.ok) return false
  const memberships = await fetch(`${base}/rest/v1/memberships?select=org_id&limit=1`, { headers })
  if (!memberships.ok) return false
  const list = (await memberships.json().catch(() => [])) as unknown[]
  return Array.isArray(list) && list.length > 0
}

interface Turn {
  role: 'user' | 'assistant'
  content: string
}

/** Checks the conversation the app sent: alternating turns, ending with the person. */
export function readTurns(raw: unknown): Turn[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_TURNS) return null
  const turns: Turn[] = []
  for (const [i, item] of raw.entries()) {
    if (!item || typeof item !== 'object') return null
    const { role, content } = item as { role?: unknown; content?: unknown }
    const want = i % 2 === 0 ? 'user' : 'assistant'
    if (role !== want || typeof content !== 'string') return null
    const text = content.trim()
    if (!text || text.length > MAX_TURN_CHARS) return null
    turns.push({ role: want, content: text })
  }
  return turns[turns.length - 1]?.role === 'user' ? turns : null
}

async function ask(request: Request, env: AgentEnv): Promise<Response> {
  if (!env.ANTHROPIC_API_KEY) return json({ error: 'not_set_up' }, 503)
  const token = bearerOf(request)
  if (!token || !(await isMember(env, token))) return json({ error: 'Sign in again first.' }, 401)

  const body = (await request.json().catch(() => null)) as { agent?: unknown; messages?: unknown; context?: unknown } | null
  const agent = body?.agent
  if (!isAgentKind(agent)) return json({ error: 'Unknown helper.' }, 400)
  const turns = readTurns(body?.messages)
  if (!turns) return json({ error: 'That question was too long or out of order.' }, 400)
  const context = typeof body?.context === 'string' ? body.context.slice(0, MAX_CONTEXT_CHARS) : ''

  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
  const writer = writable.getWriter()
  const encoder = new TextEncoder()
  const send = (event: unknown) => writer.write(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))

  const run = async () => {
    try {
      const stream = client.beta.messages.stream({
        model: MODEL,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: effortFor(agent) },
        system: agentSystem(agent, context),
        messages: turns,
      })
      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
          await send({ text: event.delta.text })
        }
      }
      const final = await stream.finalMessage()
      if (final.stop_reason === 'refusal') {
        await send({ error: 'Claude couldn’t help with that one. Try asking another way.' })
      } else if (final.stop_reason === 'max_tokens') {
        await send({ text: '\n\n(Cut short. Ask me to carry on.)' })
      }
      await send({ done: true })
    } catch (err) {
      await send({ error: friendly(err) })
    } finally {
      await writer.close().catch(() => undefined)
    }
  }

  // The stream keeps the worker alive while the answer arrives.
  void run()
  return new Response(readable, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}

function effortFor(agent: AgentKind): 'medium' | 'high' {
  return agent === 'expert' ? 'medium' : 'high'
}

function friendly(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return 'The Claude API key was refused. Check it in Cloudflare.'
  if (err instanceof Anthropic.PermissionDeniedError) return 'The Claude API key isn’t allowed to use this model.'
  if (err instanceof Anthropic.RateLimitError) return 'Claude is busy or the key hit its limit. Try again in a minute.'
  if (err instanceof Anthropic.APIConnectionError) return 'Couldn’t reach Claude. Try again.'
  if (err instanceof Anthropic.APIError) return `Claude answered with an error (${err.status ?? 'unknown'}). Try again.`
  return 'Something went wrong. Try again.'
}

export async function handleAgent(request: Request, env: AgentEnv, url: URL): Promise<Response | null> {
  if (url.pathname === '/api/agent/setup' && request.method === 'GET') return json({ ready: Boolean(env.ANTHROPIC_API_KEY) })
  if (url.pathname === '/api/agent' && request.method === 'POST') return ask(request, env)
  if (url.pathname.startsWith('/api/agent')) return json({ error: 'Not found' }, 404)
  return null
}

// The demo: the whole app with made-up sample data, at ?demo. It answers the
// app's database requests in the browser from src/demo/data.json (made by
// scripts/make-demo-data.sh from the real migrations), so every screen shows
// the same columns and sums as the real thing. Changes last until the page
// reloads; nothing is sent or saved anywhere.

type Row = Record<string, unknown>
interface DemoData {
  generated_at: string
  user: { id: string; email: string }
  tables: Record<string, Row[] | null>
  rpc: Record<string, unknown>
}

export function isDemo(): boolean {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).has('demo')
}

/** ?demo=new shows the app as a brand-new label sees it: no songs, artists or numbers yet. */
export function isNewLabelDemo(): boolean {
  if (typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).get('demo') === 'new'
}

const NEW_LABEL_KEEPS = new Set(['organizations', 'studio_settings'])

export function asNewLabel(raw: DemoData): DemoData {
  const tables: DemoData['tables'] = {}
  for (const [name, list] of Object.entries(raw.tables)) {
    if (NEW_LABEL_KEEPS.has(name)) tables[name] = list
    else if (name === 'profiles') tables[name] = (list ?? []).filter((r) => r.id === raw.user.id)
    else if (name === 'memberships') tables[name] = (list ?? []).filter((r) => r.user_id === raw.user.id)
    else tables[name] = []
  }
  return { ...raw, tables, rpc: {} }
}

export const DEMO_USER = { id: 'd0000000-0000-4000-8000-000000000001', email: 'you@fyba.demo' }

/** A session the Supabase client accepts without asking any server. */
export function demoSessionStorage(key: string): { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void } {
  const now = Math.floor(Date.now() / 1000)
  const session = {
    access_token: 'demo.demo.demo',
    refresh_token: 'demo',
    token_type: 'bearer',
    expires_in: 60 * 60 * 24 * 365,
    expires_at: now + 60 * 60 * 24 * 365,
    user: {
      id: DEMO_USER.id,
      aud: 'authenticated',
      role: 'authenticated',
      email: DEMO_USER.email,
      app_metadata: { provider: 'email' },
      user_metadata: { display_name: 'Fyba' },
      created_at: new Date().toISOString(),
    },
  }
  const store = new Map<string, string>([[key, JSON.stringify(session)]])
  return {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => void store.set(k, v),
    removeItem: (k) => void store.delete(k),
  }
}

// -----------------------------------------------------------------------------
// Dates move with today, so the demo never looks stale.
// -----------------------------------------------------------------------------
const DAY = 86_400_000
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
const STAMP = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/

export function shiftDates<T>(value: T, days: number): T {
  if (!days) return value
  if (typeof value === 'string') {
    if (DATE_ONLY.test(value)) {
      const d = new Date(`${value}T00:00:00Z`)
      return new Date(d.getTime() + days * DAY).toISOString().slice(0, 10) as T
    }
    if (STAMP.test(value)) {
      const d = new Date(value)
      return (Number.isNaN(d.getTime()) ? value : new Date(d.getTime() + days * DAY).toISOString()) as T
    }
    return value
  }
  if (Array.isArray(value)) return value.map((v) => shiftDates(v, days)) as T
  if (value && typeof value === 'object') {
    const out: Row = {}
    for (const [k, v] of Object.entries(value as Row)) out[k] = shiftDates(v, days)
    return out as T
  }
  return value
}

let loaded: Promise<DemoData> | null = null
function data(): Promise<DemoData> {
  loaded ??= import('./data.json').then((m) => {
    const raw = (m.default ?? m) as unknown as DemoData
    const days = Math.round((Date.now() - new Date(raw.generated_at).getTime()) / DAY)
    const shifted = shiftDates(raw, days)
    return isNewLabelDemo() ? asNewLabel(shifted) : shifted
  })
  return loaded
}

// -----------------------------------------------------------------------------
// A small stand-in for Supabase's REST API (the parts the app uses).
// -----------------------------------------------------------------------------
function compare(a: unknown, b: unknown): number {
  if (a === b) return 0
  if (a === null || a === undefined) return 1
  if (b === null || b === undefined) return -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b))
}

function asText(v: unknown): string {
  return v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)
}

export function matches(row: Row, column: string, filter: string): boolean {
  const dot = filter.indexOf('.')
  let op = filter.slice(0, dot)
  let arg = filter.slice(dot + 1)
  let negate = false
  if (op === 'not') {
    negate = true
    const d2 = arg.indexOf('.')
    op = arg.slice(0, d2)
    arg = arg.slice(d2 + 1)
  }
  const value = row[column]
  let result: boolean
  switch (op) {
    case 'eq':
      result = asText(value) === arg
      break
    case 'neq':
      result = asText(value) !== arg
      break
    case 'in': {
      const list = arg.replace(/^\(|\)$/g, '').split(',').map((s) => s.replace(/^"|"$/g, ''))
      result = list.includes(asText(value))
      break
    }
    case 'is':
      result = arg === 'null' ? value === null || value === undefined : asText(value) === arg
      break
    case 'gte':
      result = value !== null && value !== undefined && compare(value, Number.isNaN(Number(arg)) ? arg : Number(arg)) >= 0
      break
    case 'gt':
      result = value !== null && value !== undefined && compare(value, Number.isNaN(Number(arg)) ? arg : Number(arg)) > 0
      break
    case 'lte':
      result = value !== null && value !== undefined && compare(value, Number.isNaN(Number(arg)) ? arg : Number(arg)) <= 0
      break
    case 'lt':
      result = value !== null && value !== undefined && compare(value, Number.isNaN(Number(arg)) ? arg : Number(arg)) < 0
      break
    case 'cs':
      result = Array.isArray(value) && arg.replace(/^\{|\}$/g, '').split(',').every((x) => (value as unknown[]).map(asText).includes(x))
      break
    case 'ilike':
    case 'like': {
      const re = new RegExp(`^${arg.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/%/g, '.*')}$`, op === 'ilike' ? 'i' : '')
      result = re.test(asText(value))
      break
    }
    default:
      result = true
  }
  return negate ? !result : result
}

const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'or', 'on_conflict', 'columns'])

function filterRows(rows: Row[], params: URLSearchParams): Row[] {
  let out = rows
  for (const [key, filter] of params) {
    if (RESERVED.has(key)) continue
    out = out.filter((r) => matches(r, key, filter))
  }
  return out
}

function orderRows(rows: Row[], order: string | null): Row[] {
  if (!order) return rows
  const keys = order.split(',').map((part) => {
    const [column, ...mods] = part.split('.')
    return { column: column!, desc: mods.includes('desc'), nullsFirst: mods.includes('nullsfirst') }
  })
  return [...rows].sort((a, b) => {
    for (const k of keys) {
      const av = a[k.column]
      const bv = b[k.column]
      const an = av === null || av === undefined
      const bn = bv === null || bv === undefined
      if (an !== bn) return (an ? -1 : 1) * (k.nullsFirst ? 1 : -1)
      const c = compare(av, bv)
      if (c) return k.desc ? -c : c
    }
    return 0
  })
}

function pick(row: Row, select: string | null): Row {
  if (!select || select.trim() === '*') return { ...row }
  const out: Row = {}
  for (const raw of select.split(',')) {
    const name = raw.trim().split(':')[0]!.trim()
    if (name) out[name] = row[name] ?? null
  }
  return out
}

function reply(body: unknown, status = 200): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function uuid(): string {
  return crypto.randomUUID()
}

export async function demoFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = input instanceof Request ? input : null
  const url = new URL(request ? request.url : String(input))
  const method = (init?.method ?? request?.method ?? 'GET').toUpperCase()
  const headers = new Headers(init?.headers ?? request?.headers)
  const bodyText = typeof init?.body === 'string' ? init.body : request ? await request.clone().text() : ''
  const db = await data()
  const path = url.pathname

  if (path.startsWith('/auth/v1/')) {
    if (path.endsWith('/user')) return reply({ id: db.user.id, email: db.user.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} })
    if (path.endsWith('/logout')) return new Response(null, { status: 204 })
    return reply({})
  }
  if (path.startsWith('/storage/v1/')) return reply({ statusCode: '404', error: 'not_found', message: 'Not in the demo' }, 400)

  const rpc = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(path)?.[1]
  if (rpc) {
    const args = (bodyText ? JSON.parse(bodyText) : {}) as Record<string, unknown>
    if (rpc === 'blast_audience') {
      const fans = (db.tables.fans ?? []).filter((f) => f.artist_id === args.p_artist && !f.unsubscribed_at)
      const only = (args.p_countries as string[] | undefined) ?? []
      return reply(fans.filter((f) => !only.length || only.includes(String(f.country))).length)
    }
    if (rpc in db.rpc) return reply(db.rpc[rpc] ?? null)
    return reply(null)
  }

  const table = /^\/rest\/v1\/([a-z_]+)$/.exec(path)?.[1]
  if (!table) return reply({ message: 'Not in the demo' }, 404)
  const rows = (db.tables[table] ??= [])
  const params = url.searchParams
  const select = params.get('select')
  const single = (headers.get('accept') ?? '').includes('vnd.pgrst.object')
  const wantsRows = (headers.get('prefer') ?? '').includes('return=representation')

  const finish = (list: Row[], status = 200) => {
    if (single) {
      if (list.length !== 1) return reply({ code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${list.length} rows`, hint: null }, 406)
      return reply(pick(list[0]!, select), status)
    }
    return reply(list.map((r) => pick(r, select)), status)
  }

  if (method === 'GET' || method === 'HEAD') {
    let list = orderRows(filterRows(rows, params), params.get('order'))
    const offset = Number(params.get('offset') ?? 0)
    const limit = params.get('limit')
    list = list.slice(offset, limit ? offset + Number(limit) : undefined)
    return finish(list)
  }
  if (method === 'POST') {
    const body = bodyText ? (JSON.parse(bodyText) as Row | Row[]) : {}
    const now = new Date().toISOString()
    const added = (Array.isArray(body) ? body : [body]).map((r) => ({ id: uuid(), created_at: now, updated_at: now, ...r }))
    rows.push(...added)
    return wantsRows ? finish(added, 201) : new Response(null, { status: 201 })
  }
  if (method === 'PATCH') {
    const body = bodyText ? (JSON.parse(bodyText) as Row) : {}
    const hit = filterRows(rows, params)
    for (const r of hit) Object.assign(r, body, { updated_at: new Date().toISOString() })
    return wantsRows ? finish(hit) : new Response(null, { status: 204 })
  }
  if (method === 'DELETE') {
    const hit = new Set(filterRows(rows, params))
    db.tables[table] = rows.filter((r) => !hit.has(r))
    return wantsRows ? finish([...hit]) : new Response(null, { status: 204 })
  }
  return reply({ message: 'Not in the demo' }, 405)
}

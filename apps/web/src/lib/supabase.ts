import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { demoFetch, demoSessionStorage, isDemo } from '../demo/demo'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()

/** Null until apps/web/.env.local holds the project URL and publishable key. At ?demo, sample data in the browser. */
export const supabase: SupabaseClient | null = isDemo()
  ? createClient('https://demo.fyba.invalid', 'demo', {
      global: { fetch: demoFetch },
      auth: {
        storageKey: 'fyba-demo-auth',
        storage: demoSessionStorage('fyba-demo-auth'),
        persistSession: true,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    })
  : url && key
    ? createClient(url, key, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      })
    : null

export function db(): SupabaseClient {
  if (!supabase) throw new Error('Fyba OS is not connected to a database yet.')
  return supabase
}

interface Result {
  data: unknown
  error: { message: string } | null
}

/** Rows from a query, or throw its error. */
export function rows<T>(result: Result): T[] {
  if (result.error) throw result.error
  return (result.data ?? []) as T[]
}

/** The value from an RPC or single-row query, or throw its error. */
export function value<T>(result: Result): T {
  if (result.error) throw result.error
  return result.data as T
}

/** Throw if a write failed. */
export function ok(result: { error: { message: string } | null }): void {
  if (result.error) throw result.error
}

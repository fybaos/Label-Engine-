import { BEAT_COLUMNS, LICENCE_COLUMNS } from './beats'
import { useLoad, type Loaded } from './hooks'
import { CLAIM_COLUMNS } from './royalties'
import { STUDIO_COLUMNS, type StudioData, type StudioSettings } from './studio'
import { db, rows, value } from './supabase'
import { useWorkspace } from '../workspace'

/** Everything on the studio desk for the current label. RLS decides what comes back. */
export function useStudioData(): Loaded<StudioData> {
  const { org } = useWorkspace()
  return useLoad<StudioData>(async () => {
    const client = db()
    const q = (table: string, columns: string) => client.from(table).select(columns).eq('org_id', org.id).limit(5000)
    const [settings, rates, clients, jobs, lines, sessions, versions, payments, beats, licences, claims] = await Promise.all([
      client.from('studio_settings').select(STUDIO_COLUMNS.settings).eq('org_id', org.id).maybeSingle(),
      q('rates', STUDIO_COLUMNS.rates).order('position').order('name'),
      q('clients', STUDIO_COLUMNS.clients).order('name'),
      q('jobs', STUDIO_COLUMNS.jobs).order('updated_at', { ascending: false }),
      q('job_lines', STUDIO_COLUMNS.lines),
      q('job_sessions', STUDIO_COLUMNS.sessions),
      q('job_versions', STUDIO_COLUMNS.versions),
      q('job_payments', STUDIO_COLUMNS.payments),
      q('beats', BEAT_COLUMNS).order('title'),
      q('beat_licences', LICENCE_COLUMNS).order('created_at'),
      q('payment_claims', CLAIM_COLUMNS).eq('status', 'pending').order('created_at'),
    ])
    return {
      settings: value<StudioSettings | null>(settings),
      rates: rows(rates),
      clients: rows(clients),
      jobs: rows(jobs),
      lines: rows(lines),
      sessions: rows(sessions),
      versions: rows(versions),
      payments: rows(payments),
      beats: rows(beats),
      licences: rows(licences),
      claims: rows(claims),
    }
  }, org.id)
}

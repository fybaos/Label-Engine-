// Phase 10, protection: tracing a leaked copy back to whose it was.
import { useState } from 'react'
import { BackLink, Button, Dot, ErrorNote, Field, PageHeader } from '../components/ui'
import { sha256Hex } from '../lib/network'
import { decodeAudioFile } from '../lib/preview'
import { mixDown, traceLeak, type TraceResult } from '../lib/tracemark'
import type { NetworkData } from './Network'

export function TracePage({ data }: { data: NetworkData }) {
  const [packId, setPackId] = useState(data.packs[0]?.id ?? '')
  const tracks = data.tracks.filter((t) => t.pack_id === packId)
  const [trackId, setTrackId] = useState('')
  const [original, setOriginal] = useState<File | null>(null)
  const [leak, setLeak] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<(TraceResult & { names: Map<string, string> }) | null>(null)
  const track = tracks.find((t) => t.id === trackId) ?? tracks[0]

  async function run() {
    if (!track || !original || !leak) return
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      if (track.file_sha256 && (await sha256Hex(original)) !== track.file_sha256) {
        throw new Error(`That isn’t the original file used for “${track.title}”.`)
      }
      const sends = data.sends.filter((s) => s.pack_id === packId && data.files.some((f) => f.send_id === s.id && f.track_id === track.id))
      if (!sends.length) throw new Error('No copies of this track were sent.')
      const [a, b] = await Promise.all([decodeAudioFile(original), decodeAudioFile(leak)])
      const names = new Map(sends.map((s) => [s.mark_code, data.contacts.find((c) => c.id === s.contact_id)?.name ?? 'Removed contact']))
      const traced = traceLeak(mixDown(a.channels), mixDown(b.channels), sends.map((s) => s.mark_code), Math.round(a.sampleRate * 2))
      setResult({ ...traced, names })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <BackLink href="#/network/packs">DJ packs</BackLink>
      <PageHeader title="Trace a leak">Both files are read on this device. Nothing is uploaded.</PageHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Pack">
          <select className="input" value={packId} onChange={(e) => (setPackId(e.target.value), setTrackId(''), setResult(null))}>
            {data.packs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Track">
          <select className="input" value={track?.id ?? ''} onChange={(e) => (setTrackId(e.target.value), setResult(null))}>
            {tracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Your original">
          <input className="input" type="file" accept="audio/*" onChange={(e) => setOriginal(e.target.files?.[0] ?? null)} />
        </Field>
        <Field label="The leaked file">
          <input className="input" type="file" accept="audio/*,video/*" onChange={(e) => setLeak(e.target.files?.[0] ?? null)} />
        </Field>
      </div>
      <div className="mt-4">
        <Button variant="primary" busy={busy} disabled={!track || !original || !leak} onClick={() => void run()}>
          {busy ? 'Checking…' : 'Trace it'}
        </Button>
      </div>
      <div className="mt-3">
        <ErrorNote message={error} />
      </div>
      {result ? (
        <section className="mt-8">
          {result.match ? (
            <p className="flex items-center gap-2 text-xl font-semibold">
              <Dot tone="red" />
              {result.names.get(result.match)}’s copy
            </p>
          ) : (
            <p className="text-xl font-semibold">No copy matches</p>
          )}
          <p className="mt-1 text-sm text-muted">
            {result.match
              ? `Code ${result.match}. A score far above the rest means a match; chance stays under 5.`
              : 'It may be from before the pack, a different mix, or too short or too heavily changed to read.'}
          </p>
          <ul className="rows mt-4">
            {result.scores.slice(0, 6).map((s) => (
              <li key={s.code} className="flex items-center gap-4 py-2">
                <span className="min-w-0 flex-1">{result.names.get(s.code)}</span>
                <span className="font-mono text-sm text-muted">{s.code}</span>
                <span className="w-14 text-right tabular-nums">{s.score.toFixed(1)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

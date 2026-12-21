// The clip maker: a vertical (or square) video of a song's hook with the
// artwork and the lyrics, made in the browser. Nothing is posted: you download
// or share the file yourself.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, Pause, Play, Share2, Sparkles } from 'lucide-react'
import { Button, ErrorNote, Field, SectionTitle } from '../components/ui'
import { artworkPublicUrl } from '../lib/artwork'
import type { Release } from '../lib/catalog'
import {
  CLIP_LENGTHS,
  clampStart,
  clipFileName,
  FORMATS,
  loudestWindow,
  parseLyrics,
  peaks,
  pickMimeType,
  usableTimings,
  type ClipFormat,
} from '../lib/clip'
import { decodeSong, drawFrame, loadArtwork, makeBackdrop, playClip, type ClipScene, type Playback } from '../lib/clipRender'
import { formatSeconds } from '../lib/preview'
import { formatDay } from '../lib/studio'
import { dayKey, deviceTimeZone } from '../lib/time'
import { useWorkspace } from '../workspace'

function defaultFooter(release: Release): string {
  const today = dayKey(new Date(), deviceTimeZone())
  if (!release.release_date) return 'Link in bio'
  if (release.release_date <= today) return 'Out now everywhere · link in bio'
  return `Out ${formatDay(release.release_date)} · link in bio`
}

function parseClock(text: string): number | null {
  const m = /^\s*(?:(\d+):)?(\d+(?:\.\d+)?)\s*$/.exec(text)
  if (!m) return null
  return Number(m[1] ?? 0) * 60 + Number(m[2])
}

export function ClipMaker({ release }: { release: Release }) {
  return (
    <div>
      <a href={`#/catalog/${release.id}/launch`} className="mb-4 inline-flex text-sm font-medium text-muted hover:text-ink">
        ← Launch “{release.title}”
      </a>
      <ClipEditor release={release} />
    </div>
  )
}

function ClipEditor({ release }: { release: Release }) {
  const { artistById } = useWorkspace()
  const [song, setSong] = useState<AudioBuffer | null>(null)
  const [songName, setSongName] = useState('')
  const [start, setStart] = useState(0)
  const [startText, setStartText] = useState('0:00')
  const [length, setLength] = useState<number>(30)
  const [format, setFormat] = useState<ClipFormat>('story')
  const [title, setTitle] = useState(release.title)
  const [artist, setArtist] = useState(artistById.get(release.artist_id)?.name ?? '')
  const [footer, setFooter] = useState(() => defaultFooter(release))
  const [artwork, setArtwork] = useState<ImageBitmap | null>(null)
  const [lyrics, setLyrics] = useState('')
  const [tapped, setTapped] = useState<number[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [mode, setMode] = useState<'idle' | 'preview' | 'record' | 'tap'>('idle')
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState<{ url: string; blob: Blob; name: string } | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const playback = useRef<Playback | null>(null)
  const tapStart = useRef(0)
  const cancelled = useRef(false)

  const lines = useMemo(() => parseLyrics(lyrics), [lyrics])
  const levels = useMemo(() => (song ? peaks(song.getChannelData(0), 240) : []), [song])
  const duration = song?.duration ?? 0
  const recordable = useMemo(
    () => pickMimeType((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)),
    [],
  )

  // The release artwork, if there is one.
  useEffect(() => {
    const url = artworkPublicUrl(release.artwork_path)
    if (!url) return
    let gone = false
    loadArtwork(url).then(
      (bitmap) => !gone && setArtwork(bitmap),
      () => undefined,
    )
    return () => {
      gone = true
    }
  }, [release.artwork_path])

  // Tapped timings belong to one set of lines and one start.
  useEffect(() => {
    setTapped(null)
  }, [lyrics, start, length])

  // Stop anything playing when leaving the page.
  useEffect(() => () => playback.current?.stop(), [])
  useEffect(() => () => (result ? URL.revokeObjectURL(result.url) : undefined), [result])

  const scene = useMemo<ClipScene>(
    () => ({
      format,
      title: title.trim(),
      artist: artist.trim(),
      footer: footer.trim(),
      lines,
      timings: usableTimings(tapped, lines.length, length),
      artwork,
      backdrop: makeBackdrop(artwork, format),
      length: Math.min(length, Math.max(1, duration - start) || length),
    }),
    [format, title, artist, footer, lines, tapped, length, artwork, duration, start],
  )

  // A still of the first lyric line whenever the look changes.
  useEffect(() => {
    if (mode !== 'idle' || !canvas.current) return
    const c = canvas.current
    c.width = FORMATS[format].width
    c.height = FORMATS[format].height
    const t = scene.timings[0] !== undefined ? scene.timings[0] + 0.5 : 0
    drawFrame(c.getContext('2d')!, scene, t, 0)
  }, [scene, mode, format])

  function moveStart(next: number) {
    const clamped = clampStart(next, length, duration)
    setStart(clamped)
    setStartText(formatSeconds(clamped) || '0:00')
  }

  async function pickSong(file: File | undefined) {
    if (!file) return
    setError(null)
    setBusy('Reading the song…')
    try {
      const decoded = await decodeSong(file)
      setSong(decoded)
      setSongName(file.name.replace(/\.[^.]+$/, ''))
      const guess = loudestWindow(peaks(decoded.getChannelData(0), 400), decoded.duration, length)
      setStart(guess)
      setStartText(formatSeconds(guess) || '0:00')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  async function pickArtwork(file: File | undefined) {
    if (!file) return
    try {
      setArtwork(await loadArtwork(file))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  function run(kind: 'preview' | 'record' | 'tap') {
    if (!song || !canvas.current) return
    setError(null)
    setResult(null)
    cancelled.current = false
    try {
      const p = playClip({ canvas: canvas.current, scene, audio: song, start, record: kind === 'record', onProgress: setProgress })
      playback.current = p
      setMode(kind)
      if (kind === 'tap') {
        tapStart.current = performance.now() + 100
        setTapped([])
      }
      void p.done.then((blob) => {
        playback.current = null
        setMode('idle')
        setProgress(0)
        if (kind === 'record' && blob && blob.size && !cancelled.current) {
          const ext = blob.type.includes('mp4') ? 'mp4' : 'webm'
          setResult({ url: URL.createObjectURL(blob), blob, name: clipFileName([artist, title], start, ext) })
        }
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  function stop() {
    cancelled.current = true
    playback.current?.stop()
  }

  function tap() {
    setTapped((list) => {
      const next = [...(list ?? [])]
      if (next.length >= lines.length) return next
      next.push(Math.round(((performance.now() - tapStart.current) / 1000) * 100) / 100)
      return next
    })
  }

  async function share() {
    if (!result) return
    const file = new File([result.blob], result.name, { type: result.blob.type })
    try {
      await navigator.share({ files: [file], title: `${artist} – ${title}` })
    } catch {
      // Cancelled, or sharing files isn't supported: the download still works.
    }
  }

  const canShare = Boolean(result && typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File([result.blob], result.name, { type: result.blob.type })] }))
  const playing = mode !== 'idle'
  const tapsLeft = mode === 'tap' ? lines.length - (tapped?.length ?? 0) : 0

  return (
    <div>
      <header className="mb-6">
        <h1 className="text-[1.75rem] leading-tight md:text-[2rem]">Make a clip</h1>
        <p className="mt-1 max-w-[62ch] text-muted">
          A short video of the hook with the artwork and lyrics, ready for Reels, TikTok, Shorts and WhatsApp status. It’s
          made on this device; nothing is posted for you.
        </p>
      </header>

      <section>
        <SectionTitle title="1. The song" />
        <Field label="The song file" hint="The master or a good MP3. It stays on this device.">
          <input className="input" type="file" accept="audio/*,.wav,.mp3,.m4a,.aif,.aiff,.flac" onChange={(e) => void pickSong(e.target.files?.[0])} disabled={playing} />
        </Field>
        {busy ? <p className="mt-2 text-sm text-muted" role="status">{busy}</p> : null}
        {song ? (
          <div className="mt-4 grid gap-3">
            <Waveform levels={levels} duration={duration} start={start} length={length} onPick={(t) => moveStart(t - length / 2)} disabled={playing} />
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Starts at">
                <input
                  className="input w-24"
                  value={startText}
                  onChange={(e) => setStartText(e.target.value)}
                  onBlur={() => {
                    const t = parseClock(startText)
                    if (t === null) setStartText(formatSeconds(start) || '0:00')
                    else moveStart(t)
                  }}
                  disabled={playing}
                />
              </Field>
              <Field label="Length">
                <select className="input" value={length} onChange={(e) => setLength(Number(e.target.value))} disabled={playing}>
                  {CLIP_LENGTHS.map((s) => (
                    <option key={s} value={s}>
                      {s} seconds
                    </option>
                  ))}
                </select>
              </Field>
              <Button variant="ghost" disabled={playing} onClick={() => moveStart(loudestWindow(peaks(song.getChannelData(0), 400), duration, length))}>
                <Sparkles size={16} aria-hidden="true" /> Use the loudest part
              </Button>
            </div>
            <p className="text-sm text-muted">
              {songName}: {formatSeconds(duration)} long. Clip runs {formatSeconds(start) || '0:00'} to {formatSeconds(Math.min(duration, start + length))}.
            </p>
          </div>
        ) : null}
      </section>

      <section className="mt-10">
        <SectionTitle title="2. The look" />
        <div className="mt-2 grid gap-4 sm:grid-cols-2">
          <Field label="Shape" hint={FORMATS[format].hint}>
            <select className="input" value={format} onChange={(e) => setFormat(e.target.value as ClipFormat)} disabled={playing}>
              {(Object.keys(FORMATS) as ClipFormat[]).map((f) => (
                <option key={f} value={f}>
                  {FORMATS[f].label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Artwork" hint={artwork ? 'Using the release artwork. Pick another image to change it.' : 'Add the cover art (JPG or PNG).'}>
            <input className="input" type="file" accept="image/*" onChange={(e) => void pickArtwork(e.target.files?.[0])} disabled={playing} />
          </Field>
          <Field label="Title">
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} disabled={playing} />
          </Field>
          <Field label="Artist">
            <input className="input" value={artist} onChange={(e) => setArtist(e.target.value)} maxLength={80} disabled={playing} />
          </Field>
          <Field label="Bottom line" className="sm:col-span-2" hint="Like “Out Friday · link in bio”. Leave empty for none.">
            <input className="input" value={footer} onChange={(e) => setFooter(e.target.value)} maxLength={80} disabled={playing} />
          </Field>
        </div>
      </section>

      <section className="mt-10">
        <SectionTitle title="3. The lyrics" />
        <Field label="The words in this part of the song, one line per line" hint="Leave empty for no lyrics.">
          <textarea className="input min-h-32" value={lyrics} onChange={(e) => setLyrics(e.target.value)} disabled={playing} />
        </Field>
        {lines.length ? (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button variant="quiet" disabled={!song || playing} onClick={() => run('tap')}>
              Time the lines
            </Button>
            <p className="text-sm text-muted">
              {tapped && tapped.length === lines.length && mode === 'idle'
                ? 'Timed to your taps.'
                : 'Lines are spread evenly. Time them for a tighter fit: the clip plays and you tap as each line starts.'}
            </p>
          </div>
        ) : null}
      </section>

      <section className="mt-10">
        <SectionTitle title="4. Preview and save" />
        <div className="mt-3 grid gap-4 md:grid-cols-[minmax(0,20rem)_1fr]">
          <canvas
            ref={canvas}
            className="w-full rounded-xl border border-line bg-sunken"
            style={{ aspectRatio: `${FORMATS[format].width} / ${FORMATS[format].height}` }}
            aria-label="Clip preview"
          />
          <div className="grid content-start gap-3">
            {mode === 'tap' ? (
              <div className="grid gap-3 rounded-xl bg-sunken p-4">
                <p className="font-medium">{tapsLeft > 0 ? `Tap as “${lines[lines.length - tapsLeft]}” starts` : 'All lines timed.'}</p>
                <Button variant="primary" className="h-16 text-lg" onClick={tap} disabled={tapsLeft <= 0}>
                  Tap
                </Button>
                <Button variant="ghost" onClick={stop}>
                  Stop
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {mode === 'preview' ? (
                  <Button variant="quiet" onClick={stop}>
                    <Pause size={16} aria-hidden="true" /> Stop
                  </Button>
                ) : (
                  <Button variant="quiet" disabled={!song || playing} onClick={() => run('preview')}>
                    <Play size={16} aria-hidden="true" /> Play preview
                  </Button>
                )}
                {mode === 'record' ? (
                  <Button variant="ghost" onClick={stop}>
                    Cancel
                  </Button>
                ) : (
                  <Button variant="primary" disabled={!song || playing || !recordable} onClick={() => run('record')}>
                    Make the video
                  </Button>
                )}
              </div>
            )}
            {mode === 'record' ? (
              <p className="text-sm text-muted" role="status">
                Recording in real time, {Math.round(progress * 100)}%. Keep this tab open and in front.
              </p>
            ) : null}
            {!recordable ? <p className="text-sm text-warn">This browser can’t record video. Use Chrome, Edge or Safari.</p> : null}
            {recordable?.ext === 'webm' ? (
              <p className="text-sm text-muted">This browser saves WebM. For Instagram, make it in Chrome, Edge or Safari for an MP4.</p>
            ) : null}
            {!song ? <p className="text-sm text-muted">Add the song file to preview.</p> : null}
            <ErrorNote message={error} />
            {result ? (
              <div className="grid gap-2 rounded-xl bg-sunken p-4">
                <p className="font-medium">Your clip is ready.</p>
                <div className="flex flex-wrap gap-2">
                  <a className="btn btn-primary" href={result.url} download={result.name}>
                    <Download size={16} aria-hidden="true" /> Download
                  </a>
                  {canShare ? (
                    <Button variant="quiet" onClick={() => void share()}>
                      <Share2 size={16} aria-hidden="true" /> Share
                    </Button>
                  ) : null}
                </div>
                <p className="text-sm text-muted">{result.name}</p>
              </div>
            ) : null}
          </div>
        </div>
      </section>
    </div>
  )
}

function Waveform({
  levels,
  duration,
  start,
  length,
  onPick,
  disabled,
}: {
  levels: number[]
  duration: number
  start: number
  length: number
  onPick: (seconds: number) => void
  disabled: boolean
}) {
  const from = duration ? start / duration : 0
  const to = duration ? Math.min(1, (start + length) / duration) : 0
  return (
    <button
      type="button"
      disabled={disabled}
      className="relative flex h-20 w-full items-center gap-px overflow-hidden rounded-lg bg-sunken px-1"
      aria-label="Pick where the clip starts"
      onClick={(e) => {
        const rect = e.currentTarget.getBoundingClientRect()
        onPick(((e.clientX - rect.left) / rect.width) * duration)
      }}
    >
      {levels.map((v, i) => {
        const at = i / levels.length
        const inside = at >= from && at < to
        return (
          <span
            key={i}
            className="flex-1 rounded-sm"
            style={{ height: `${Math.max(4, v * 100)}%`, background: inside ? 'var(--ink)' : 'var(--line-strong)' }}
          />
        )
      })}
    </button>
  )
}

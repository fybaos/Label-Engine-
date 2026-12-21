// The meme maker: top-and-bottom, caption, "them vs me" and big-words memes
// for Instagram, TikTok, X and WhatsApp, made in the browser from a photo, a
// video or the release artwork. Add a piece of the song and it saves as a
// video. Nothing is posted for you: you download or share the file.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, Share2, Shuffle, Sparkles } from 'lucide-react'
import { Button, ErrorNote, Field, PageHeader } from '../components/ui'
import { artworkPublicUrl } from '../lib/artwork'
import { FORMATS, loudestWindow, peaks, type ClipFormat } from '../lib/clip'
import { decodeSong, loadArtwork } from '../lib/clipRender'
import { useLoad } from '../lib/hooks'
import { MEME_IDEAS, MEME_STYLES, fillIdea, memeFileName, tagLine, type MemeStyle } from '../lib/meme'
import { drawMeme, memePng, recordMeme, type MemePicture } from '../lib/memeRender'
import { formatSeconds } from '../lib/preview'
import { db, rows } from '../lib/supabase'
import { takeHanded } from '../lib/videoClient'
import { useWorkspace } from '../workspace'

interface ReleaseOption {
  id: string
  title: string
  artist_id: string
  artwork_path: string | null
}

const VIDEO_LENGTHS = [7, 10, 15, 30] as const

async function pictureFrom(file: File): Promise<MemePicture> {
  if (file.type.startsWith('video/')) {
    const video = document.createElement('video')
    video.src = URL.createObjectURL(file)
    video.muted = true
    video.playsInline = true
    video.loop = true
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve()
      video.onerror = () => reject(new Error('That video can’t be read here. Try an MP4.'))
    })
    return video
  }
  return loadArtwork(file)
}

export function MemesScreen() {
  const { org, artistById } = useWorkspace()
  const releases = useLoad<ReleaseOption[]>(
    async () =>
      rows<ReleaseOption>(
        await db().from('releases').select('id, title, artist_id, artwork_path').eq('org_id', org.id).order('release_date', { ascending: false, nullsFirst: true }).limit(200),
      ),
    org.id,
  )
  const [releaseId, setReleaseId] = useState('')
  const release = releases.data?.find((r) => r.id === releaseId) ?? null
  const artistName = release ? (artistById.get(release.artist_id)?.name ?? null) : null

  const [style, setStyle] = useState<MemeStyle>('caption')
  const [format, setFormat] = useState<ClipFormat>('square')
  const [texts, setTexts] = useState<string[]>(() => MEME_IDEAS[0]!.texts.map((t) => fillIdea(t, null, null)))
  const [pictures, setPictures] = useState<(MemePicture | null)[]>([null, null])
  const [artwork, setArtwork] = useState<ImageBitmap | null>(null)
  const [extra, setExtra] = useState('link in bio')
  const [showTag, setShowTag] = useState(true)
  const [song, setSong] = useState<AudioBuffer | null>(null)
  const [start, setStart] = useState(0)
  const [length, setLength] = useState<number>(10)
  const [busy, setBusy] = useState<string | null>(null)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [idea, setIdea] = useState(0)
  const canvas = useRef<HTMLCanvasElement>(null)

  // A video just made with AI arrives as the first picture.
  useEffect(() => {
    const file = takeHanded()
    if (file) void choosePicture(0, file)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    let live = true
    const url = artworkPublicUrl(release?.artwork_path)
    if (!url) return setArtwork(null)
    loadArtwork(url)
      .then((a) => live && setArtwork(a))
      .catch(() => live && setArtwork(null))
    return () => {
      live = false
    }
  }, [release?.artwork_path])

  const scene = useMemo(
    () => ({
      style,
      format,
      texts,
      pictures,
      backdrop: artwork,
      tag: showTag ? tagLine(release?.title ?? null, artistName, extra) : '',
    }),
    [style, format, texts, pictures, artwork, showTag, release?.title, artistName, extra],
  )
  const moving = song !== null || pictures.some((p) => p instanceof HTMLVideoElement)

  useEffect(() => {
    if (!canvas.current || busy === 'record') return
    drawMeme(canvas.current, scene)
    const videos = pictures.filter((p): p is HTMLVideoElement => p instanceof HTMLVideoElement)
    if (!videos.length) return
    let frame = 0
    for (const v of videos) void v.play().catch(() => undefined)
    const tick = () => {
      if (canvas.current) drawMeme(canvas.current, scene)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [scene, pictures, busy])

  function applyIdea(next: number) {
    const pick = MEME_IDEAS[next % MEME_IDEAS.length]!
    setIdea(next)
    setStyle(pick.style)
    setTexts(pick.texts.map((t) => fillIdea(t, release?.title ?? null, artistName)))
  }
  function pickStyle(s: MemeStyle) {
    setStyle(s)
    const n = MEME_STYLES[s].texts.length
    setTexts((t) => Array.from({ length: n }, (_, i) => t[i] ?? ''))
  }
  async function choosePicture(i: number, file: File | undefined) {
    if (!file) return
    setError(null)
    try {
      const p = await pictureFrom(file)
      setPictures((all) => all.map((old, j) => (j === i ? p : old)))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That file can’t be used.')
    }
  }
  async function chooseSong(file: File | undefined) {
    if (!file) return
    setError(null)
    setBusy('song')
    try {
      const audio = await decodeSong(file)
      const levels = peaks(audio.getChannelData(0), 400)
      setSong(audio)
      setStart(loudestWindow(levels, audio.duration, length))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That song can’t be read.')
    } finally {
      setBusy(null)
    }
  }
  async function save(share: boolean) {
    if (!canvas.current) return
    setError(null)
    try {
      let blob: Blob
      let name: string
      if (moving) {
        setBusy('record')
        setProgress(0)
        const v = await recordMeme({ canvas: canvas.current, scene, audio: song, start, length, onProgress: setProgress })
        blob = v.blob
        name = memeFileName([artistName, release?.title ?? null], v.ext)
      } else {
        setBusy('save')
        drawMeme(canvas.current, scene)
        blob = await memePng(canvas.current)
        name = memeFileName([artistName, release?.title ?? null], 'png')
      }
      const file = new File([blob], name, { type: blob.type })
      if (share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] })
      } else {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(blob)
        a.download = name
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 4000)
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError(e instanceof Error ? e.message : 'That didn’t save.')
    } finally {
      setBusy(null)
    }
  }

  const needs = MEME_STYLES[style].pictures
  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <PageHeader title="Memes" />
        <a href="#/memes/ai" className="btn btn-quiet shrink-0">
          <Sparkles size={16} aria-hidden="true" /> AI video
        </a>
      </div>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,26rem)_1fr]">
        <div>
          <canvas
            ref={canvas}
            className="w-full rounded-xl bg-sunken"
            style={{ aspectRatio: `${FORMATS[format].width} / ${FORMATS[format].height}` }}
            aria-label="Meme preview"
          />
          {busy === 'record' ? (
            <p className="mt-2 text-sm text-muted">Recording {Math.round(progress * 100)}%</p>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="primary" busy={busy !== null} onClick={() => void save(false)}>
              <Download size={16} aria-hidden="true" /> {moving ? 'Save video' : 'Save picture'}
            </Button>
            {typeof navigator !== 'undefined' && 'share' in navigator ? (
              <Button variant="quiet" busy={busy !== null} onClick={() => void save(true)}>
                <Share2 size={16} aria-hidden="true" /> Share
              </Button>
            ) : null}
          </div>
          <ErrorNote message={error} />
        </div>

        <div className="grid content-start gap-5">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Style">
            {(Object.keys(MEME_STYLES) as MemeStyle[]).map((s) => (
              <button key={s} type="button" className="chip" aria-pressed={style === s} onClick={() => pickStyle(s)}>
                {MEME_STYLES[s].label}
              </button>
            ))}
            <button type="button" className="chip" onClick={() => applyIdea(idea + 1)}>
              <Shuffle size={14} aria-hidden="true" /> Idea
            </button>
          </div>

          {MEME_STYLES[style].texts.map((label, i) => (
            <Field key={`${style}-${i}`} label={label}>
              <textarea
                className="input min-h-16"
                value={texts[i] ?? ''}
                maxLength={220}
                onChange={(e) => setTexts((t) => t.map((x, j) => (j === i ? e.target.value : x)))}
              />
            </Field>
          ))}

          <div className={`grid gap-3 ${needs > 1 ? 'sm:grid-cols-2' : ''}`}>
            {Array.from({ length: needs }, (_, i) => (
              <Field key={i} label={needs > 1 ? `Picture ${i + 1}` : 'Picture or video'}>
                <input className="input" type="file" accept="image/*,video/*" onChange={(e) => void choosePicture(i, e.target.files?.[0])} />
              </Field>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Song">
              <select className="input" value={releaseId} onChange={(e) => setReleaseId(e.target.value)}>
                <option value="">None</option>
                {(releases.data ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title}
                    {artistById.get(r.artist_id) ? ` · ${artistById.get(r.artist_id)!.name}` : ''}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Shape">
              <select className="input" value={format} onChange={(e) => setFormat(e.target.value as ClipFormat)}>
                {(Object.keys(FORMATS) as ClipFormat[]).map((f) => (
                  <option key={f} value={f}>
                    {FORMATS[f].label}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-[auto_1fr] sm:items-end">
            <label className="flex items-center gap-2 pb-2 text-sm">
              <input type="checkbox" checked={showTag} onChange={(e) => setShowTag(e.target.checked)} /> Song line
            </label>
            <Field label="After the song name">
              <input className="input" value={extra} onChange={(e) => setExtra(e.target.value)} maxLength={60} disabled={!showTag} />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Sound" hint={song ? `From ${formatSeconds(start)}, the loudest part` : 'Adds the hook and saves as video'}>
              <input className="input" type="file" accept="audio/*" onChange={(e) => void chooseSong(e.target.files?.[0])} />
            </Field>
            {moving ? (
              <Field label="Length">
                <select className="input" value={length} onChange={(e) => setLength(Number(e.target.value))}>
                  {VIDEO_LENGTHS.map((l) => (
                    <option key={l} value={l}>
                      {l} seconds
                    </option>
                  ))}
                </select>
              </Field>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}

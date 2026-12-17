// Draws and records clips in the browser: canvas frames plus the song's audio,
// captured with MediaRecorder. Nothing is uploaded; the file is downloaded.
import { clipLayout, fadeIn, lineAt, pickMimeType, wrapText, type ClipFormat } from './clip'

export interface ClipScene {
  format: ClipFormat
  title: string
  artist: string
  footer: string
  lines: string[]
  timings: number[]
  artwork: ImageBitmap | null
  /** Blurred backdrop, made once per artwork and format. */
  backdrop: HTMLCanvasElement
  length: number
}

const FONT = '"Instrument Sans Variable", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'

/** A soft, dark backdrop from the artwork (or a plain dark one): a tiny copy scaled up blurs it. */
export function makeBackdrop(artwork: ImageBitmap | null, format: ClipFormat): HTMLCanvasElement {
  const { width, height } = clipLayout(format)
  const out = document.createElement('canvas')
  out.width = width
  out.height = height
  const ctx = out.getContext('2d')!
  ctx.fillStyle = '#0f1013'
  ctx.fillRect(0, 0, width, height)
  if (artwork) {
    const tiny = document.createElement('canvas')
    tiny.width = 12
    tiny.height = Math.max(1, Math.round((12 * height) / width))
    const t = tiny.getContext('2d')!
    const side = Math.min(artwork.width, artwork.height)
    const sw = (side * width) / height
    t.drawImage(artwork, (artwork.width - sw) / 2, (artwork.height - side) / 2, sw, side, 0, 0, tiny.width, tiny.height)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(tiny, 0, 0, width, height)
  }
  const shade = ctx.createLinearGradient(0, 0, 0, height)
  shade.addColorStop(0, 'rgba(0,0,0,0.35)')
  shade.addColorStop(0.6, 'rgba(0,0,0,0.5)')
  shade.addColorStop(1, 'rgba(0,0,0,0.75)')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, width, height)
  return out
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, size: number, weight: number): number {
  let s = size
  ctx.font = `${weight} ${s}px ${FONT}`
  while (s > 24 && ctx.measureText(text).width > maxWidth) {
    s -= 2
    ctx.font = `${weight} ${s}px ${FONT}`
  }
  return s
}

/** One frame at time t (seconds into the clip); level is the music's loudness, 0..1. */
export function drawFrame(ctx: CanvasRenderingContext2D, scene: ClipScene, t: number, level: number) {
  const l = clipLayout(scene.format)
  ctx.drawImage(scene.backdrop, 0, 0)

  // Artwork, breathing a little with the music.
  const pulse = 1 + Math.min(level, 1) * 0.025
  const size = l.art.size * pulse
  const x = l.art.x - (size - l.art.size) / 2
  const y = l.art.y - (size - l.art.size) / 2
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.45)'
  ctx.shadowBlur = 60
  ctx.shadowOffsetY = 24
  roundedRect(ctx, x, y, size, size, 28)
  ctx.fillStyle = '#1a1b20'
  ctx.fill()
  ctx.restore()
  if (scene.artwork) {
    ctx.save()
    roundedRect(ctx, x, y, size, size, 28)
    ctx.clip()
    const side = Math.min(scene.artwork.width, scene.artwork.height)
    ctx.drawImage(scene.artwork, (scene.artwork.width - side) / 2, (scene.artwork.height - side) / 2, side, side, x, y, size, size)
    ctx.restore()
  }

  // Title and artist.
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = '#ffffff'
  fitText(ctx, scene.title, l.width - l.margin * 2, scene.format === 'story' ? 64 : 54, 650)
  ctx.fillText(scene.title, l.width / 2, l.titleY)
  ctx.fillStyle = 'rgba(255,255,255,0.72)'
  fitText(ctx, scene.artist, l.width - l.margin * 2, scene.format === 'story' ? 44 : 38, 500)
  ctx.fillText(scene.artist, l.width / 2, l.artistY)

  // The lyric line, fading in.
  const { index, since } = lineAt(scene.timings, t)
  const line = index >= 0 ? scene.lines[index] : undefined
  if (line) {
    const fontSize = scene.format === 'story' ? 66 : 56
    ctx.font = `700 ${fontSize}px ${FONT}`
    const wrapped = wrapText(line, l.lyricWidth, (s) => ctx.measureText(s).width, 3)
    const lineHeight = fontSize * 1.18
    const top = l.lyricY - ((wrapped.length - 1) * lineHeight) / 2
    ctx.globalAlpha = fadeIn(since)
    ctx.fillStyle = '#ffffff'
    ctx.shadowColor = 'rgba(0,0,0,0.5)'
    ctx.shadowBlur = 18
    wrapped.forEach((text, i) => ctx.fillText(text, l.width / 2, top + i * lineHeight + (1 - fadeIn(since)) * 18))
    ctx.shadowBlur = 0
    ctx.globalAlpha = 1
  }

  // Footer and progress.
  if (scene.footer) {
    ctx.fillStyle = 'rgba(255,255,255,0.85)'
    fitText(ctx, scene.footer, l.width - l.margin * 2, 38, 600)
    ctx.fillText(scene.footer, l.width / 2, l.footerY)
  }
  const barWidth = l.width - l.margin * 2
  ctx.fillStyle = 'rgba(255,255,255,0.22)'
  roundedRect(ctx, l.margin, l.barY, barWidth, 8, 4)
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  roundedRect(ctx, l.margin, l.barY, Math.max(8, barWidth * Math.min(1, t / scene.length)), 8, 4)
  ctx.fill()
}

export interface Playback {
  done: Promise<Blob | null>
  stop: () => void
}

/**
 * Plays the clip on `canvas` from `audio` (start..start+length). With record,
 * it also captures the canvas and sound and resolves with the video file.
 */
export function playClip(options: {
  canvas: HTMLCanvasElement
  scene: ClipScene
  audio: AudioBuffer
  start: number
  record: boolean
  onProgress?: (fraction: number) => void
}): Playback {
  const { canvas, scene, audio, start, record, onProgress } = options
  const layout = clipLayout(scene.format)
  canvas.width = layout.width
  canvas.height = layout.height
  const ctx = canvas.getContext('2d')!
  const audioCtx = new AudioContext()
  const source = audioCtx.createBufferSource()
  source.buffer = audio
  const gain = audioCtx.createGain()
  const analyser = audioCtx.createAnalyser()
  analyser.fftSize = 512
  source.connect(gain)
  gain.connect(analyser)
  gain.connect(audioCtx.destination)
  // Short fades so the clip doesn't click in or out.
  const t0 = audioCtx.currentTime + 0.1
  gain.gain.setValueAtTime(0, t0)
  gain.gain.linearRampToValueAtTime(1, t0 + 0.3)
  gain.gain.setValueAtTime(1, t0 + scene.length - 0.6)
  gain.gain.linearRampToValueAtTime(0, t0 + scene.length)

  let recorder: MediaRecorder | null = null
  const chunks: Blob[] = []
  let mime = ''
  if (record) {
    const picked = pickMimeType((type) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type))
    if (!picked) throw new Error('This browser can’t record video. Try Chrome, Edge or Safari on a computer or phone.')
    mime = picked.mime
    const dest = audioCtx.createMediaStreamDestination()
    gain.connect(dest)
    const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()])
    recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000, audioBitsPerSecond: 192_000 })
    recorder.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data)
    }
  }

  const samples = new Uint8Array(analyser.fftSize)
  let frame = 0
  let stopped = false
  let finish: (blob: Blob | null) => void = () => undefined
  const done = new Promise<Blob | null>((resolve) => (finish = resolve))

  const draw = () => {
    if (stopped) return
    const t = Math.max(0, audioCtx.currentTime - t0)
    analyser.getByteTimeDomainData(samples)
    let peak = 0
    for (const v of samples) peak = Math.max(peak, Math.abs(v - 128) / 128)
    drawFrame(ctx, scene, Math.min(t, scene.length), peak)
    onProgress?.(Math.min(1, t / scene.length))
    if (t >= scene.length) return end()
    frame = requestAnimationFrame(draw)
  }

  const end = () => {
    if (stopped) return
    stopped = true
    cancelAnimationFrame(frame)
    try {
      source.stop()
    } catch {
      // Already stopped.
    }
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = () => {
        void audioCtx.close()
        finish(new Blob(chunks, { type: mime.split(';')[0] }))
      }
      recorder.stop()
    } else {
      void audioCtx.close()
      finish(null)
    }
  }

  drawFrame(ctx, scene, 0, 0)
  recorder?.start(1000)
  source.start(t0, start, scene.length + 0.2)
  frame = requestAnimationFrame(draw)
  return {
    done,
    stop: () => {
      if (recorder) recorder.ondataavailable = null
      chunks.length = 0
      end()
    },
  }
}

/** Decodes an audio file for the clip maker. */
export async function decodeSong(file: File): Promise<AudioBuffer> {
  const ctx = new AudioContext()
  try {
    return await ctx.decodeAudioData(await file.arrayBuffer())
  } catch {
    throw new Error('That file can’t be read as audio here. Try a WAV, MP3 or M4A.')
  } finally {
    void ctx.close()
  }
}

/** Loads artwork from a file or an address. */
export async function loadArtwork(source: Blob | string): Promise<ImageBitmap> {
  const blob = typeof source === 'string' ? await (await fetch(source)).blob() : source
  try {
    return await createImageBitmap(blob)
  } catch {
    throw new Error('That artwork can’t be read. Use a JPG or PNG.')
  }
}

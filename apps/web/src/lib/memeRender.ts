// Draws memes on a canvas, and records them as video when there's a moving
// picture or a piece of the song. Nothing is uploaded; files are downloaded.
import { pickMimeType, wrapText, type ClipFormat } from './clip'
import { coverCrop, fitSize, memeLayout, type MemeStyle, type Rect } from './meme'

export type MemePicture = ImageBitmap | HTMLVideoElement

export interface MemeScene {
  style: MemeStyle
  format: ClipFormat
  texts: string[]
  pictures: (MemePicture | null)[]
  /** Blurred backdrop for the "big words" style and empty picture boxes. */
  backdrop: ImageBitmap | null
  tag: string
}

const BOLD = '"Anton", "Impact", "Haettenschweiler", "Arial Narrow Bold", "Arial Black", sans-serif'
const SANS = '"Instrument Sans Variable", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'

function sizeOf(p: MemePicture): { w: number; h: number } {
  return p instanceof HTMLVideoElement ? { w: p.videoWidth || 1, h: p.videoHeight || 1 } : { w: p.width, h: p.height }
}

function drawPicture(ctx: CanvasRenderingContext2D, p: MemePicture | null, box: Rect, fallback: ImageBitmap | null) {
  ctx.save()
  ctx.beginPath()
  ctx.rect(box.x, box.y, box.w, box.h)
  ctx.clip()
  const pic = p ?? fallback
  if (pic) {
    const { w, h } = sizeOf(pic)
    const c = coverCrop(w, h, box)
    ctx.drawImage(pic, c.sx, c.sy, c.sWidth, c.sHeight, box.x, box.y, box.w, box.h)
    if (!p) {
      ctx.fillStyle = 'rgba(0,0,0,0.45)'
      ctx.fillRect(box.x, box.y, box.w, box.h)
    }
  } else {
    // No picture yet: a warm gradient, so the meme still looks finished.
    const g = ctx.createLinearGradient(box.x, box.y, box.x + box.w, box.y + box.h)
    g.addColorStop(0, '#1f1147')
    g.addColorStop(0.55, '#7c2d5b')
    g.addColorStop(1, '#f59e0b')
    ctx.fillStyle = g
    ctx.fillRect(box.x, box.y, box.w, box.h)
  }
  ctx.restore()
}

function drawBackdrop(ctx: CanvasRenderingContext2D, art: ImageBitmap | null, width: number, height: number) {
  const g = ctx.createLinearGradient(0, 0, width, height)
  g.addColorStop(0, '#120a2a')
  g.addColorStop(1, '#3b1530')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, width, height)
  if (art) {
    ctx.save()
    ctx.filter = 'blur(40px) brightness(0.55)'
    const c = coverCrop(art.width, art.height, { x: 0, y: 0, w: width, h: height })
    ctx.drawImage(art, c.sx, c.sy, c.sWidth, c.sHeight, -60, -60, width + 120, height + 120)
    ctx.restore()
  }
}

function drawText(ctx: CanvasRenderingContext2D, text: string, box: MemeLayoutText, upper: boolean) {
  const value = upper ? text.toUpperCase() : text
  if (!value.trim()) return
  const family = box.look === 'outline' ? BOLD : SANS
  const weight = box.look === 'outline' ? 400 : 700
  const max = box.look === 'outline' ? 120 : box.look === 'ink' ? 76 : 96
  const measureAt = (size: number) => {
    ctx.font = `${weight} ${size}px ${family}`
    return wrapText(value, box.w, (s) => ctx.measureText(s).width, 8).length
  }
  const size = fitSize(measureAt, box, max)
  ctx.font = `${weight} ${size}px ${family}`
  const lines = wrapText(value, box.w, (s) => ctx.measureText(s).width, 8)
  const lineH = size * 1.12
  const total = lines.length * lineH
  let y = box.align === 'top' ? box.y : box.align === 'bottom' ? box.y + box.h - total : box.y + (box.h - total) / 2
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  for (const line of lines) {
    const x = box.x + box.w / 2
    if (box.look === 'outline') {
      ctx.lineJoin = 'round'
      ctx.lineWidth = Math.max(4, size * 0.12)
      ctx.strokeStyle = '#000'
      ctx.strokeText(line, x, y)
      ctx.fillStyle = '#fff'
      ctx.fillText(line, x, y)
    } else {
      ctx.fillStyle = box.look === 'ink' ? '#111' : '#fff'
      ctx.fillText(line, x, y)
    }
    y += lineH
  }
}

type MemeLayoutText = ReturnType<typeof memeLayout>['texts'][number]

export function drawMeme(canvas: HTMLCanvasElement, scene: MemeScene) {
  const layout = memeLayout(scene.style, scene.format)
  if (canvas.width !== layout.width) canvas.width = layout.width
  if (canvas.height !== layout.height) canvas.height = layout.height
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, layout.width, layout.height)
  if (scene.style === 'quote' || scene.style === 'compare') drawBackdrop(ctx, scene.backdrop, layout.width, layout.height)
  else {
    ctx.fillStyle = '#0f1013'
    ctx.fillRect(0, 0, layout.width, layout.height)
  }
  layout.pictures.forEach((box, i) => drawPicture(ctx, scene.pictures[i] ?? null, box, scene.backdrop))
  if (layout.band) {
    ctx.fillStyle = '#fff'
    ctx.fillRect(layout.band.x, layout.band.y, layout.band.w, layout.band.h)
  }
  if (scene.style === 'classic') {
    // a soft shade under the words so they read on any picture
    const g = ctx.createLinearGradient(0, 0, 0, layout.height)
    g.addColorStop(0, 'rgba(0,0,0,0.25)')
    g.addColorStop(0.3, 'rgba(0,0,0,0)')
    g.addColorStop(0.7, 'rgba(0,0,0,0)')
    g.addColorStop(1, 'rgba(0,0,0,0.35)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, layout.width, layout.height)
  }
  layout.texts.forEach((box, i) => drawText(ctx, scene.texts[i] ?? '', box, scene.style === 'classic'))
  if (scene.tag.trim()) {
    const t = layout.tag
    ctx.font = `600 ${Math.round(t.h * 0.62)}px ${SANS}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const w = Math.min(t.w, ctx.measureText(scene.tag).width + t.h)
    ctx.fillStyle = 'rgba(0,0,0,0.55)'
    ctx.beginPath()
    ctx.roundRect(layout.width / 2 - w / 2, t.y, w, t.h, t.h / 2)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.fillText(scene.tag, layout.width / 2, t.y + t.h / 2, t.w - t.h)
  }
}

export function memePng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('That picture couldn’t be saved.'))), 'image/png'))
}

/**
 * Records the meme as a video: the canvas redrawn each frame (so a video
 * picture moves) with the song from `start`, for `length` seconds.
 */
export async function recordMeme(options: {
  canvas: HTMLCanvasElement
  scene: MemeScene
  audio: AudioBuffer | null
  start: number
  length: number
  onProgress?: (fraction: number) => void
}): Promise<{ blob: Blob; ext: string }> {
  const { canvas, scene, audio, start, length, onProgress } = options
  const picked = pickMimeType((type) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type))
  if (!picked) throw new Error('This browser can’t record video. Try Chrome, Edge or Safari.')
  drawMeme(canvas, scene)
  const videos = scene.pictures.filter((p): p is HTMLVideoElement => p instanceof HTMLVideoElement)
  const audioCtx = new AudioContext()
  const dest = audioCtx.createMediaStreamDestination()
  let source: AudioBufferSourceNode | null = null
  const t0 = audioCtx.currentTime + 0.1
  if (audio) {
    source = audioCtx.createBufferSource()
    source.buffer = audio
    const gain = audioCtx.createGain()
    gain.gain.setValueAtTime(0, t0)
    gain.gain.linearRampToValueAtTime(1, t0 + 0.3)
    gain.gain.setValueAtTime(1, t0 + length - 0.6)
    gain.gain.linearRampToValueAtTime(0, t0 + length)
    source.connect(gain)
    gain.connect(dest)
    gain.connect(audioCtx.destination)
  }
  const tracks = [...canvas.captureStream(30).getVideoTracks(), ...(audio ? dest.stream.getAudioTracks() : [])]
  const recorder = new MediaRecorder(new MediaStream(tracks), { mimeType: picked.mime, videoBitsPerSecond: 8_000_000 })
  const chunks: Blob[] = []
  recorder.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data)
  }
  for (const v of videos) {
    v.currentTime = 0
    v.muted = true
    v.loop = true
    await v.play().catch(() => undefined)
  }
  recorder.start(1000)
  source?.start(t0, start, length + 0.2)
  await new Promise<void>((resolve) => {
    const tick = () => {
      const t = audioCtx.currentTime - t0
      drawMeme(canvas, scene)
      onProgress?.(Math.max(0, Math.min(1, t / length)))
      if (t >= length) return resolve()
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  const blob = await new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: picked.mime.split(';')[0] }))
    recorder.stop()
  })
  try {
    source?.stop()
  } catch {
    // already stopped
  }
  for (const v of videos) v.pause()
  void audioCtx.close()
  return { blob, ext: picked.ext }
}

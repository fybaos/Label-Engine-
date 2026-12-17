// The clip maker's arithmetic: picking the hook, timing lyric lines, laying out
// the frame, wrapping text. Pure, so it's tested without a browser; the
// drawing and recording live in clipRender.ts.

export type ClipFormat = 'story' | 'portrait' | 'square'

export const FORMATS: Record<ClipFormat, { width: number; height: number; label: string; hint: string }> = {
  story: { width: 1080, height: 1920, label: 'Vertical 9:16', hint: 'Reels, TikTok, Shorts, Stories, WhatsApp status' },
  portrait: { width: 1080, height: 1350, label: 'Portrait 4:5', hint: 'Instagram and Facebook feed' },
  square: { width: 1080, height: 1080, label: 'Square 1:1', hint: 'Feeds and X' },
}

export const CLIP_LENGTHS = [15, 20, 30, 45, 60] as const

/** Loudness per bucket (0..1, peak-normalised) for drawing the waveform. */
export function peaks(samples: Float32Array, buckets: number): number[] {
  const out = new Array<number>(buckets).fill(0)
  if (!samples.length || buckets <= 0) return out
  const size = samples.length / buckets
  let max = 0
  for (let b = 0; b < buckets; b++) {
    const from = Math.floor(b * size)
    const to = Math.max(from + 1, Math.floor((b + 1) * size))
    let sum = 0
    for (let i = from; i < to && i < samples.length; i++) sum += (samples[i] ?? 0) ** 2
    const rms = Math.sqrt(sum / (to - from))
    out[b] = rms
    if (rms > max) max = rms
  }
  return max > 0 ? out.map((v) => v / max) : out
}

/**
 * Start (in seconds) of the loudest stretch of `length` seconds: usually the
 * hook or the drop. Skips the first and last few seconds; works from bucket
 * loudness where each bucket is `duration / levels.length` seconds.
 */
export function loudestWindow(levels: readonly number[], duration: number, length: number): number {
  if (!levels.length || duration <= length) return 0
  const per = duration / levels.length
  const width = Math.max(1, Math.round(length / per))
  const skip = Math.min(Math.floor(levels.length / 10), Math.round(5 / per))
  let best = skip
  let bestSum = -1
  let sum = 0
  for (let i = skip; i < levels.length; i++) {
    sum += levels[i] ?? 0
    if (i - skip >= width) sum -= levels[i - width] ?? 0
    if (i - skip + 1 >= width) {
      const start = i - width + 1
      if (start * per + length > duration - Math.min(3, duration / 20)) break
      if (sum > bestSum) {
        bestSum = sum
        best = start
      }
    }
  }
  return clampStart(Math.round(best * per * 10) / 10, length, duration)
}

/** Keeps a clip inside the song. */
export function clampStart(start: number, length: number, duration: number): number {
  if (!Number.isFinite(start) || start < 0) return 0
  return Math.max(0, Math.min(start, Math.max(0, duration - length)))
}

/** One lyric line per non-empty line of text. */
export function parseLyrics(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .slice(0, 60)
}

/** Without tapped timings, lines share the clip evenly (after a 1 s lead-in). */
export function evenTimings(count: number, length: number, leadIn = 1): number[] {
  if (count <= 0) return []
  const lead = Math.min(leadIn, length / 4)
  const each = (length - lead) / count
  return Array.from({ length: count }, (_, i) => Math.round((lead + i * each) * 100) / 100)
}

/** Which line shows at time t (seconds into the clip), and how far into it. */
export function lineAt(timings: readonly number[], t: number): { index: number; since: number } {
  let index = -1
  for (let i = 0; i < timings.length; i++) {
    if ((timings[i] ?? Infinity) <= t) index = i
    else break
  }
  return { index, since: index >= 0 ? t - (timings[index] ?? 0) : 0 }
}

/** Tapped timings must rise; a missing or out-of-order tap falls back to even spacing. */
export function usableTimings(tapped: readonly number[] | null, count: number, length: number): number[] {
  if (!tapped || tapped.length !== count) return evenTimings(count, length)
  for (let i = 0; i < tapped.length; i++) {
    const t = tapped[i] ?? -1
    if (t < 0 || t > length || (i > 0 && t <= (tapped[i - 1] ?? 0))) return evenTimings(count, length)
  }
  return [...tapped]
}

/** Greedy word wrap with a measuring function (canvas measureText in the app). */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number, maxLines = 4): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    const next = current ? `${current} ${word}` : word
    if (measure(next) <= maxWidth || !current) {
      current = next
    } else {
      lines.push(current)
      current = word
    }
  }
  if (current) lines.push(current)
  if (lines.length <= maxLines) return lines
  const kept = lines.slice(0, maxLines)
  kept[maxLines - 1] = `${kept[maxLines - 1]}…`
  return kept
}

export interface Box {
  x: number
  y: number
  size: number
}

export interface ClipLayout {
  width: number
  height: number
  art: Box
  titleY: number
  artistY: number
  lyricY: number
  lyricWidth: number
  footerY: number
  barY: number
  margin: number
}

/** Where everything sits in each format. */
export function clipLayout(format: ClipFormat): ClipLayout {
  const { width, height } = FORMATS[format]
  const margin = Math.round(width * 0.08)
  if (format === 'story') {
    const size = Math.round(width * 0.74)
    const artY = Math.round(height * 0.14)
    return {
      width,
      height,
      margin,
      art: { x: (width - size) / 2, y: artY, size },
      titleY: artY + size + 110,
      artistY: artY + size + 170,
      lyricY: Math.round(height * 0.74),
      lyricWidth: width - margin * 2,
      footerY: height - 150,
      barY: height - 96,
    }
  }
  if (format === 'portrait') {
    const size = Math.round(width * 0.56)
    const artY = Math.round(height * 0.08)
    return {
      width,
      height,
      margin,
      art: { x: (width - size) / 2, y: artY, size },
      titleY: artY + size + 90,
      artistY: artY + size + 142,
      lyricY: Math.round(height * 0.78),
      lyricWidth: width - margin * 2,
      footerY: height - 96,
      barY: height - 56,
    }
  }
  const size = Math.round(width * 0.42)
  const artY = Math.round(height * 0.08)
  return {
    width,
    height,
    margin,
    art: { x: (width - size) / 2, y: artY, size },
    titleY: artY + size + 80,
    artistY: artY + size + 128,
    lyricY: Math.round(height * 0.74),
    lyricWidth: width - margin * 2,
    footerY: height - 80,
    barY: height - 44,
  }
}

/** The best format the browser can record: MP4 where it can (Instagram wants it), else WebM. */
export function pickMimeType(isSupported: (type: string) => boolean): { mime: string; ext: 'mp4' | 'webm' } | null {
  const options: { mime: string; ext: 'mp4' | 'webm' }[] = [
    { mime: 'video/mp4;codecs=avc1.640028,mp4a.40.2', ext: 'mp4' },
    { mime: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4' },
    { mime: 'video/mp4', ext: 'mp4' },
    { mime: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mime: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mime: 'video/webm', ext: 'webm' },
  ]
  return options.find((o) => isSupported(o.mime)) ?? null
}

/** "j-wave-island-love-clip-0m42s.mp4" */
export function clipFileName(parts: string[], start: number, ext: string): string {
  const base = parts
    .join(' ')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  const whole = Math.round(start)
  return `${base || 'clip'}-clip-${Math.floor(whole / 60)}m${String(whole % 60).padStart(2, '0')}s.${ext}`
}

/** Opacity for a line that came in `since` seconds ago: a quick fade in. */
export function fadeIn(since: number, seconds = 0.25): number {
  return Math.max(0, Math.min(1, since / seconds))
}

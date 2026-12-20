// The meme maker's layouts and starter lines. Pure, so it's tested without a
// browser; drawing and recording live in memeRender.ts.
import { FORMATS, type ClipFormat } from './clip'

export type MemeStyle = 'classic' | 'caption' | 'compare' | 'quote'

export const MEME_STYLES: Record<MemeStyle, { label: string; texts: string[]; pictures: number }> = {
  classic: { label: 'Top and bottom', texts: ['Top', 'Bottom'], pictures: 1 },
  caption: { label: 'Caption', texts: ['Caption'], pictures: 1 },
  compare: { label: 'Them vs me', texts: ['Left', 'Right'], pictures: 2 },
  quote: { label: 'Big words', texts: ['Words'], pictures: 0 },
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface MemeLayout {
  width: number
  height: number
  /** Where each picture is drawn (cover-fit). */
  pictures: Rect[]
  /** Where each text goes, in the order of MEME_STYLES[style].texts. */
  texts: (Rect & { align: 'top' | 'bottom' | 'middle'; look: 'outline' | 'ink' | 'light' })[]
  /** A white band behind the caption, for the caption style. */
  band: Rect | null
  /** The song line at the foot. */
  tag: Rect
}

export function memeLayout(style: MemeStyle, format: ClipFormat): MemeLayout {
  const { width, height } = FORMATS[format]
  const pad = Math.round(width * 0.05)
  const tag = { x: pad, y: height - Math.round(height * 0.075), w: width - pad * 2, h: Math.round(height * 0.05) }
  switch (style) {
    case 'classic':
      return {
        width,
        height,
        pictures: [{ x: 0, y: 0, w: width, h: height }],
        texts: [
          { x: pad, y: pad, w: width - pad * 2, h: Math.round(height * 0.28), align: 'top', look: 'outline' },
          { x: pad, y: Math.round(height * 0.6), w: width - pad * 2, h: Math.round(height * 0.28) - tag.h, align: 'bottom', look: 'outline' },
        ],
        band: null,
        tag,
      }
    case 'caption': {
      const bandH = Math.round(height * (format === 'story' ? 0.24 : 0.3))
      return {
        width,
        height,
        pictures: [{ x: 0, y: bandH, w: width, h: height - bandH }],
        texts: [{ x: pad, y: Math.round(pad * 0.6), w: width - pad * 2, h: bandH - Math.round(pad * 1.2), align: 'middle', look: 'ink' }],
        band: { x: 0, y: 0, w: width, h: bandH },
        tag,
      }
    }
    case 'compare': {
      const top = Math.round(height * (format === 'square' ? 0.14 : 0.2))
      const half = Math.round(width / 2)
      const picH = height - top - tag.h - pad * 2
      return {
        width,
        height,
        pictures: [
          { x: 0, y: top, w: half - 4, h: picH },
          { x: half + 4, y: top, w: width - half - 4, h: picH },
        ],
        texts: [
          { x: pad / 2, y: pad / 2, w: half - pad, h: top - pad, align: 'middle', look: 'light' },
          { x: half + pad / 2, y: pad / 2, w: half - pad, h: top - pad, align: 'middle', look: 'light' },
        ],
        band: null,
        tag,
      }
    }
    case 'quote':
      return {
        width,
        height,
        pictures: [],
        texts: [{ x: pad * 1.5, y: Math.round(height * 0.2), w: width - pad * 3, h: Math.round(height * 0.55), align: 'middle', look: 'light' }],
        band: null,
        tag,
      }
  }
}

/** Where to draw a picture of size (sw, sh) to fill box, cropping the overflow. */
export function coverCrop(sw: number, sh: number, box: Rect): { sx: number; sy: number; sWidth: number; sHeight: number } {
  const scale = Math.max(box.w / sw, box.h / sh)
  const sWidth = box.w / scale
  const sHeight = box.h / scale
  return { sx: (sw - sWidth) / 2, sy: (sh - sHeight) / 2, sWidth, sHeight }
}

/** The biggest font size (px) at which the lines fit the box, between min and max. */
export function fitSize(lines: (size: number) => number, box: Rect, max: number, min = 28, lineHeight = 1.12): number {
  for (let size = max; size > min; size -= 4) {
    if (lines(size) * size * lineHeight <= box.h) return size
  }
  return min
}

/** Starter lines for reggae and dancehall memes. {song} and {artist} are filled in. */
export const MEME_IDEAS: { style: MemeStyle; texts: string[] }[] = [
  { style: 'caption', texts: ['When the riddim drop and you forget you have work in the morning'] },
  { style: 'caption', texts: ['POV: you just heard {song} for the first time'] },
  { style: 'caption', texts: ['Me pretending I\'m not going to play {song} for the 10th time today'] },
  { style: 'caption', texts: ['The selector when you ask for one more forward'] },
  { style: 'caption', texts: ['Producers at 4am: just one more snare'] },
  { style: 'classic', texts: ['Nobody:', 'Me when {song} comes on'] },
  { style: 'classic', texts: ['Them: you need sleep', 'Me: one more run of {song}'] },
  { style: 'classic', texts: ['When the bassline hits', 'And the whole dance goes quiet'] },
  { style: 'compare', texts: ['Them on a Friday', 'Me with {song} on repeat'] },
  { style: 'compare', texts: ['How it started', 'How it\'s going'] },
  { style: 'quote', texts: ['Save {song} now so you have it ready for the weekend'] },
  { style: 'quote', texts: ['Tag the friend who needs {song} today'] },
]

export function fillIdea(text: string, song: string | null, artist: string | null): string {
  return text.replace(/\{song\}/g, song?.trim() || 'this song').replace(/\{artist\}/g, artist?.trim() || 'the artist')
}

/** The line at the foot: "Hawt Of It · Fyba · link in bio". */
export function tagLine(song: string | null, artist: string | null, extra: string): string {
  return [song?.trim(), artist?.trim(), extra.trim()].filter(Boolean).join(' · ')
}

/** "fyba-hawt-of-it-meme.png" */
export function memeFileName(parts: (string | null)[], ext: string): string {
  const base = parts
    .filter(Boolean)
    .join(' ')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return `${base || 'fyba'}-meme.${ext}`
}

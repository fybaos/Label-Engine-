import { describe, expect, it } from 'vitest'
import {
  clampStart,
  clipFileName,
  clipLayout,
  evenTimings,
  FORMATS,
  lineAt,
  loudestWindow,
  parseLyrics,
  peaks,
  pickMimeType,
  usableTimings,
  wrapText,
} from './clip'

describe('finding the hook', () => {
  it('measures loudness per bucket, normalised', () => {
    const samples = new Float32Array(400)
    samples.fill(0.1, 0, 200)
    samples.fill(0.4, 200, 400)
    const out = peaks(samples, 4)
    expect(out).toHaveLength(4)
    expect(out[3]).toBeCloseTo(1)
    expect(out[0]).toBeCloseTo(0.25)
    expect(peaks(new Float32Array(0), 3)).toEqual([0, 0, 0])
  })

  it('finds the loudest stretch, away from the very start and end', () => {
    // 100 buckets of 2 s = a 200 s song, loud from 60 s to 90 s.
    const levels = Array.from({ length: 100 }, (_, i) => (i >= 30 && i < 45 ? 1 : 0.2))
    expect(loudestWindow(levels, 200, 30)).toBe(60)
    expect(loudestWindow(levels, 20, 30)).toBe(0)
  })

  it('keeps clips inside the song', () => {
    expect(clampStart(190, 30, 200)).toBe(170)
    expect(clampStart(-5, 30, 200)).toBe(0)
    expect(clampStart(Number.NaN, 30, 200)).toBe(0)
  })
})

describe('lyrics', () => {
  it('takes one line per line of text', () => {
    expect(parseLyrics('  Gyal dem sugar \n\n  sweet like   honey \r\n')).toEqual(['Gyal dem sugar', 'sweet like honey'])
  })

  it('spreads lines evenly after a lead-in', () => {
    expect(evenTimings(3, 31)).toEqual([1, 11, 21])
    expect(evenTimings(0, 30)).toEqual([])
  })

  it('knows which line is showing', () => {
    const timings = [1, 11, 21]
    expect(lineAt(timings, 0.5)).toEqual({ index: -1, since: 0 })
    expect(lineAt(timings, 12)).toEqual({ index: 1, since: 1 })
    expect(lineAt(timings, 29).index).toBe(2)
  })

  it('only uses tapped timings that make sense', () => {
    expect(usableTimings([0.5, 4, 9], 3, 15)).toEqual([0.5, 4, 9])
    expect(usableTimings([0.5, 9, 4], 3, 16)).toEqual(evenTimings(3, 16))
    expect(usableTimings([0.5], 3, 16)).toEqual(evenTimings(3, 16))
    expect(usableTimings(null, 2, 16)).toEqual(evenTimings(2, 16))
  })

  it('wraps words to the width and caps the lines', () => {
    const measure = (s: string) => s.length * 10
    expect(wrapText('one two three four', 90, measure)).toEqual(['one two', 'three', 'four'])
    expect(wrapText('a b c d e f', 10, measure, 2)).toEqual(['a', 'b…'])
    expect(wrapText('supercalifragilistic', 50, measure)).toEqual(['supercalifragilistic'])
  })
})

describe('frame and file', () => {
  it('fits everything inside each format', () => {
    for (const format of ['story', 'portrait', 'square'] as const) {
      const l = clipLayout(format)
      expect(l.width).toBe(FORMATS[format].width)
      expect(l.art.x + l.art.size).toBeLessThanOrEqual(l.width)
      expect(l.artistY).toBeLessThan(l.lyricY)
      expect(l.lyricY).toBeLessThan(l.footerY)
      expect(l.barY).toBeLessThan(l.height)
    }
  })

  it('prefers MP4 and falls back to WebM', () => {
    expect(pickMimeType((t) => t.startsWith('video/webm'))?.ext).toBe('webm')
    expect(pickMimeType((t) => t === 'video/mp4')?.mime).toBe('video/mp4')
    expect(pickMimeType(() => false)).toBeNull()
  })

  it('names the file after the song and where the clip starts', () => {
    expect(clipFileName(['J Wave', 'Island Lövé!'], 42.4, 'mp4')).toBe('j-wave-island-love-clip-0m42s.mp4')
    expect(clipFileName([''], 125, 'webm')).toBe('clip-clip-2m05s.webm')
  })
})

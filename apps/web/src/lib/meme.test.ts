import { describe, expect, it } from 'vitest'
import { MEME_IDEAS, MEME_STYLES, coverCrop, fillIdea, fitSize, memeFileName, memeLayout, tagLine, type MemeStyle } from './meme'

describe('meme layouts', () => {
  it('gives every style its pictures and texts inside the frame', () => {
    for (const style of Object.keys(MEME_STYLES) as MemeStyle[]) {
      for (const format of ['story', 'portrait', 'square'] as const) {
        const l = memeLayout(style, format)
        expect(l.pictures).toHaveLength(MEME_STYLES[style].pictures)
        expect(l.texts).toHaveLength(MEME_STYLES[style].texts.length)
        for (const r of [...l.pictures, ...l.texts, l.tag]) {
          expect(r.x).toBeGreaterThanOrEqual(0)
          expect(r.y).toBeGreaterThanOrEqual(0)
          expect(r.x + r.w).toBeLessThanOrEqual(l.width)
          expect(r.y + r.h).toBeLessThanOrEqual(l.height)
        }
      }
    }
  })
  it('crops a picture to fill its box without stretching', () => {
    const c = coverCrop(2000, 1000, { x: 0, y: 0, w: 1000, h: 1000 })
    expect(c.sWidth).toBe(1000)
    expect(c.sHeight).toBe(1000)
    expect(c.sx).toBe(500)
  })
  it('shrinks words until they fit', () => {
    const size = fitSize((s) => (s > 60 ? 6 : 3), { x: 0, y: 0, w: 100, h: 250 }, 120)
    expect(size).toBeLessThanOrEqual(72)
  })
})

describe('meme words', () => {
  it('fills in the song and artist', () => {
    expect(fillIdea('POV: you just heard {song}', 'Hawt Of It', null)).toBe('POV: you just heard Hawt Of It')
    expect(fillIdea('{song} by {artist}', null, null)).toBe('this song by the artist')
    expect(MEME_IDEAS.every((i) => i.texts.length === MEME_STYLES[i.style].texts.length)).toBe(true)
  })
  it('writes the song line and file name', () => {
    expect(tagLine('Hawt Of It', 'Fyba', 'link in bio')).toBe('Hawt Of It · Fyba · link in bio')
    expect(tagLine(null, null, '')).toBe('')
    expect(memeFileName(['Fyba', 'Hawt Of It'], 'png')).toBe('fyba-hawt-of-it-meme.png')
  })
})

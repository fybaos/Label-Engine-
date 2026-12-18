import { describe, expect, it } from 'vitest'
import { encodeMp3Chunks } from './mp3'
import { addWatermark, bellSamples, floatTo16, prepareTag, tagTimes } from './watermark'
import { formatSeconds } from './preview'

describe('watermark timing', () => {
  it('tags 8 seconds in, then every 25 seconds', () => {
    expect(tagTimes(60)).toEqual([8, 33, 58])
    expect(tagTimes(200)).toEqual([8, 33, 58, 83, 108, 133, 158, 183])
  })

  it('still tags a short clip, and never in its last second', () => {
    expect(tagTimes(4)).toEqual([1])
    expect(tagTimes(58.5)).toEqual([8, 33])
  })
})

describe('mixing the tag in', () => {
  const rate = 8000

  it('lays the bell over the music and dips the music under it', () => {
    const music = new Float32Array(rate * 3).fill(0.5)
    const bell = bellSamples(rate)
    addWatermark([music], rate, bell, [1])
    expect(music[Math.round(0.5 * rate)]).toBeCloseTo(0.5)
    const during = music.subarray(rate, rate + bell.length)
    expect(Math.max(...during.map((v) => Math.abs(v - 0.31)))).toBeGreaterThan(0.05)
    expect(music[rate * 3 - 1]).toBeCloseTo(0.5)
  })

  it('never clips past full scale', () => {
    const loud = new Float32Array(rate * 2).fill(0.99)
    addWatermark([loud], rate, bellSamples(rate, 1), [0.5])
    expect(Math.max(...loud)).toBeLessThanOrEqual(1)
    expect(Math.min(...loud)).toBeGreaterThanOrEqual(-1)
  })

  it('converts to 16-bit without wrapping', () => {
    expect([...floatTo16(new Float32Array([0, 1, -1, 2, -2, 0.5]))]).toEqual([0, 32767, -32768, 32767, -32768, 16384])
  })
})

describe('MP3 encoding', () => {
  it('produces real MP3 frames', () => {
    const rate = 44_100
    const left = new Float32Array(rate)
    for (let i = 0; i < left.length; i++) left[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / rate)
    const progress: number[] = []
    const chunks = encodeMp3Chunks([left, left.slice()], rate, 128, (f) => progress.push(f))
    const bytes = chunks.reduce((n, c) => n + c.length, 0)
    const first = chunks[0]!
    expect(first[0]).toBe(0xff)
    expect((first[1]! & 0xe0) === 0xe0).toBe(true)
    // One second at 128 kbps is about 16 KB.
    expect(bytes).toBeGreaterThan(12_000)
    expect(bytes).toBeLessThan(24_000)
    expect(progress.at(-1)).toBe(1)
  })

  it('shows lengths the way players do', () => {
    expect(formatSeconds(201.5)).toBe('3:22')
    expect(formatSeconds(59)).toBe('0:59')
    expect(formatSeconds(null)).toBe('')
  })
})

describe('producer tag', () => {
  it('mixes to mono, trims silence and sets the level', () => {
    const rate = 1000
    const left = new Float32Array(3000)
    const right = new Float32Array(3000)
    for (let i = 1000; i < 2000; i++) {
      left[i] = 0.2
      right[i] = 0.2
    }
    const tag = prepareTag([left, right], rate, 0.5)
    expect(tag.length).toBe(1000)
    expect(Math.max(...tag)).toBeCloseTo(0.5)
    expect(tag[0]).toBe(0)
  })
  it('cuts long tags to 6 seconds and returns nothing for silence', () => {
    const rate = 100
    expect(prepareTag([new Float32Array(2000).fill(0.3)], rate).length).toBe(600)
    expect(prepareTag([new Float32Array(500)], rate).length).toBe(0)
  })
})

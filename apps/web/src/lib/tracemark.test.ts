import { describe, expect, it } from 'vitest'
import { embedMark, findOffset, newMarkCode, traceLeak } from './tracemark'

const RATE = 8000

/** Something music-like: a few tones that come and go, plus a little noise. */
function music(seconds: number, seed = 1): Float32Array {
  const n = seconds * RATE
  const out = new Float32Array(n)
  let x = seed
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff
    const t = i / RATE
    const swell = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.25 * t)
    out[i] =
      0.3 * swell * Math.sin(2 * Math.PI * 220 * t) +
      0.2 * Math.sin(2 * Math.PI * 330 * t + Math.sin(t)) +
      0.1 * Math.sin(2 * Math.PI * 55 * t) +
      0.05 * ((x / 0x7fffffff) * 2 - 1)
  }
  return out
}

/** What a leak goes through: shifted, turned down, a little noise on top. */
function mangle(samples: Float32Array, shift: number, gain: number): Float32Array {
  const out = new Float32Array(samples.length + shift)
  let x = 99
  for (let i = 0; i < samples.length; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff
    out[i + shift] = gain * samples[i]! + 0.002 * ((x / 0x7fffffff) * 2 - 1)
  }
  return out
}

describe('tracemark', () => {
  const original = music(20)
  const codes = ['AAAA1111', 'BBBB2222', 'CCCC3333', 'DDDD4444']

  it('hides well under the music', () => {
    const [marked] = embedMark([original], codes[0]!)
    let signal = 0
    let added = 0
    for (let i = 0; i < original.length; i++) {
      signal += original[i]! ** 2
      added += (marked![i]! - original[i]!) ** 2
    }
    expect(10 * Math.log10(signal / added)).toBeGreaterThan(30)
  })

  it('finds the shift between a leak and the original', () => {
    expect(findOffset(original, mangle(original, 1105, 0.9), 4000)).toBe(1105)
  })

  it('names whose copy leaked, even shifted, quieter and noisy', () => {
    const [marked] = embedMark([original], codes[2]!)
    const result = traceLeak(original, mangle(marked!, 1105, 0.85), codes, 4000)
    expect(result.match).toBe('CCCC3333')
    expect(result.scores[0]!.score).toBeGreaterThan(20)
    expect(Math.abs(result.scores[1]!.score)).toBeLessThan(5)
  })

  it('names nobody when the file was never marked', () => {
    expect(traceLeak(original, mangle(original, 300, 1), codes, 4000).match).toBeNull()
  })

  it('makes readable codes', () => {
    expect(newMarkCode()).toMatch(/^[A-HJ-NP-Z2-9]{8}$/)
  })
})

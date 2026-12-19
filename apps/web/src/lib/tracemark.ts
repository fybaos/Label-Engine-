// Per-recipient forensic watermark for DJ packs and promos.
//
// Each copy carries a different quiet noise pattern, drawn from a seed (the
// recipient's code) and shaped to follow the music's loudness so it hides
// under it. To trace a leak you need the original file: the leak is lined up
// with it, the original is subtracted, and what's left is compared with every
// recipient's pattern. The right one stands out by a wide margin; the others
// look like chance.
//
// Pure functions on mono or interleaved-free channel arrays, so they run and
// are tested anywhere. Strength 0.02 sits about 34 dB under the music.

export const MARK_STRENGTH = 0.02
const ENVELOPE_WINDOW = 1024

/** xorshift32, seeded from a string, giving +1/-1 chips. */
function chips(seed: string, length: number): Int8Array {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619) >>> 0
  let x = h || 1
  const out = new Int8Array(length)
  for (let i = 0; i < length; i++) {
    x ^= x << 13
    x >>>= 0
    x ^= x >>> 17
    x ^= x << 5
    x >>>= 0
    out[i] = x & 1 ? 1 : -1
  }
  return out
}

/** Smoothed loudness of the music, so the mark is louder where the music is. */
export function envelope(samples: Float32Array, window = ENVELOPE_WINDOW): Float32Array {
  const out = new Float32Array(samples.length)
  let sum = 0
  const half = window >> 1
  for (let i = 0; i < Math.min(samples.length, half); i++) sum += Math.abs(samples[i]!)
  for (let i = 0; i < samples.length; i++) {
    const add = i + half
    const drop = i - half - 1
    if (add < samples.length) sum += Math.abs(samples[add]!)
    if (drop >= 0) sum -= Math.abs(samples[drop]!)
    const count = Math.min(samples.length, add + 1) - Math.max(0, drop + 1)
    out[i] = sum / Math.max(count, 1)
  }
  return out
}

/** Adds the recipient's pattern to every channel. Returns new arrays. */
export function embedMark(channels: Float32Array[], code: string, strength = MARK_STRENGTH): Float32Array[] {
  const length = channels[0]?.length ?? 0
  const mono = mixDown(channels)
  const env = envelope(mono)
  const pn = chips(code, length)
  return channels.map((ch) => {
    const out = new Float32Array(length)
    for (let i = 0; i < length; i++) out[i] = Math.max(-1, Math.min(1, ch[i]! + strength * env[i]! * pn[i]!))
    return out
  })
}

export function mixDown(channels: Float32Array[]): Float32Array {
  const length = channels[0]?.length ?? 0
  if (channels.length === 1) return channels[0]!
  const out = new Float32Array(length)
  for (const ch of channels) for (let i = 0; i < length; i++) out[i]! += ch[i]! / channels.length
  return out
}

/** In-place radix-2 FFT (inverse when `invert`). Lengths must be powers of two. */
function fft(re: Float64Array, im: Float64Array, invert: boolean): void {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j]!, re[i]!]
      ;[im[i], im[j]] = [im[j]!, im[i]!]
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = ((invert ? 2 : -2) * Math.PI) / len
    const wr = Math.cos(angle)
    const wi = Math.sin(angle)
    for (let i = 0; i < n; i += len) {
      let cr = 1
      let ci = 0
      for (let k = 0; k < len / 2; k++) {
        const a = i + k
        const b = a + len / 2
        const tr = re[b]! * cr - im[b]! * ci
        const ti = re[b]! * ci + im[b]! * cr
        re[b] = re[a]! - tr
        im[b] = im[a]! - ti
        re[a]! += tr
        im[a]! += ti
        const nr = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = nr
      }
    }
  }
  if (invert) for (let i = 0; i < n; i++) (re[i]! /= n), (im[i]! /= n)
}

/**
 * How far the leak is shifted against the original, in samples (positive:
 * the leak starts later). Exact cross-correlation over one window, by FFT.
 */
export function findOffset(original: Float32Array, leak: Float32Array, maxShift: number): number {
  const window = Math.min(32768, original.length)
  const start = Math.max(maxShift, Math.min(Math.floor(original.length / 4), original.length - window))
  let n = 1
  while (n < window + 2 * maxShift) n <<= 1
  const ar = new Float64Array(n)
  const ai = new Float64Array(n)
  const br = new Float64Array(n)
  const bi = new Float64Array(n)
  for (let i = 0; i < window && start + i < original.length; i++) ar[i] = original[start + i]!
  for (let i = 0; i < window + 2 * maxShift; i++) {
    const j = start - maxShift + i
    if (j >= 0 && j < leak.length) br[i] = leak[j]!
  }
  fft(ar, ai, false)
  fft(br, bi, false)
  // conj(A) * B
  for (let i = 0; i < n; i++) {
    const r = ar[i]! * br[i]! + ai[i]! * bi[i]!
    const im = ar[i]! * bi[i]! - ai[i]! * br[i]!
    ar[i] = r
    ai[i] = im
  }
  fft(ar, ai, true)
  let best = 0
  let bestScore = -Infinity
  for (let k = 0; k <= 2 * maxShift; k++) {
    if (ar[k]! > bestScore) {
      bestScore = ar[k]!
      best = k
    }
  }
  return best - maxShift
}

export interface TraceScore {
  code: string
  score: number
}

export interface TraceResult {
  offset: number
  scores: TraceScore[]
  /** The recipient, when one stands clearly above the rest. */
  match: string | null
}

/**
 * Compares a leaked copy with every recipient's pattern. Scores are z-scores:
 * chance stays near 0 (rarely past 4); the real copy scores far higher.
 */
export function traceLeak(original: Float32Array, leak: Float32Array, codes: string[], maxShift = 8000): TraceResult {
  const offset = findOffset(original, leak, maxShift)
  const length = Math.min(original.length, leak.length - Math.max(offset, 0))
  // Line the leak up and find its gain against the original.
  let oo = 0
  let ol = 0
  for (let i = 0; i < length; i++) {
    const j = i + offset
    if (j < 0 || j >= leak.length) continue
    oo += original[i]! * original[i]!
    ol += original[i]! * leak[j]!
  }
  const gain = oo > 0 ? ol / oo : 1
  const env = envelope(original)
  const residual = new Float32Array(length)
  let rr = 0
  for (let i = 0; i < length; i++) {
    const j = i + offset
    const r = j >= 0 && j < leak.length ? leak[j]! - gain * original[i]! : 0
    residual[i] = r
    rr += r * r
  }
  const scores = codes.map((code) => {
    const pn = chips(code, length)
    let num = 0
    let den = 0
    for (let i = 0; i < length; i++) {
      const w = env[i]! * pn[i]!
      num += residual[i]! * w
      den += w * w
    }
    const score = den > 0 && rr > 0 ? num / Math.sqrt(den * (rr / length)) : 0
    return { code, score: Math.round(score * 10) / 10 }
  })
  scores.sort((a, b) => b.score - a.score)
  const top = scores[0]
  const next = scores[1]
  const match = top && top.score >= 8 && (!next || top.score - next.score >= 5) ? top.code : null
  return { offset, scores, match }
}

/** An 8-character code for a recipient's copy, e.g. "K7Q2M9XD". */
export function newMarkCode(random: () => number = Math.random): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let out = ''
  for (let i = 0; i < 8; i++) out += alphabet[Math.floor(random() * alphabet.length)]
  return out
}

// Watermarked previews: a soft two-note bell over the mix every so often,
// with the music dipped a little underneath so it can't be cut out cleanly.
// Pure functions on raw samples, so they run (and are tested) anywhere.

export const PREVIEW_SAMPLE_RATE = 44_100
export const FIRST_TAG_SECONDS = 8
export const TAG_EVERY_SECONDS = 25
const BELL_SECONDS = 1.1
const DUCK_GAIN = 0.62
const RAMP_SECONDS = 0.06

/** Start times of each tag: 8 s in, then every 25 s, none in the last second. */
export function tagTimes(durationSeconds: number, first = FIRST_TAG_SECONDS, every = TAG_EVERY_SECONDS): number[] {
  const out: number[] = []
  // Short clips still get one tag, near the start.
  const start = durationSeconds <= first + 1 ? Math.min(1, Math.max(0, durationSeconds / 4)) : first
  for (let t = start; t < durationSeconds - 1; t += every) out.push(Math.round(t * 1000) / 1000)
  return out
}

/** E6 then B6, struck like a small bell (with its inharmonic overtone). */
export function bellSamples(sampleRate: number, level = 0.3): Float32Array {
  const length = Math.round(BELL_SECONDS * sampleRate)
  const out = new Float32Array(length)
  const strikes = [
    { freq: 1318.51, at: 0 },
    { freq: 1975.53, at: 0.13 },
  ]
  for (const { freq, at } of strikes) {
    const offset = Math.round(at * sampleRate)
    for (let i = offset; i < length; i++) {
      const t = (i - offset) / sampleRate
      const attack = Math.min(1, t / 0.004)
      const decay = Math.exp(-t / 0.22)
      const tone = Math.sin(2 * Math.PI * freq * t) + 0.35 * Math.sin(2 * Math.PI * freq * 2.76 * t) * Math.exp(-t / 0.08)
      out[i] = (out[i] ?? 0) + level * 0.5 * attack * decay * tone
    }
  }
  return out
}

/** Music gain at sample i of a tag that starts at `start` and lasts `length`. */
function duckAt(i: number, start: number, length: number, ramp: number): number {
  if (i < start - ramp || i >= start + length + ramp) return 1
  if (i < start) return 1 - (1 - DUCK_GAIN) * ((i - (start - ramp)) / ramp)
  if (i < start + length) return DUCK_GAIN
  return DUCK_GAIN + (1 - DUCK_GAIN) * ((i - (start + length)) / ramp)
}

/** Mixes the bell into every channel at each time, in place. */
export function addWatermark(channels: Float32Array[], sampleRate: number, bell: Float32Array, times: number[]): void {
  const ramp = Math.round(RAMP_SECONDS * sampleRate)
  for (const time of times) {
    const start = Math.round(time * sampleRate)
    for (const channel of channels) {
      const from = Math.max(0, start - ramp)
      const to = Math.min(channel.length, start + bell.length + ramp)
      for (let i = from; i < to; i++) {
        const tag = i >= start && i < start + bell.length ? (bell[i - start] ?? 0) : 0
        const mixed = (channel[i] ?? 0) * duckAt(i, start, bell.length, ramp) + tag
        channel[i] = mixed > 1 ? 1 : mixed < -1 ? -1 : mixed
      }
    }
  }
}

/** -1..1 floats to 16-bit PCM. */
export function floatTo16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length)
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i] ?? 0
    const clamped = s > 1 ? 1 : s < -1 ? -1 : s
    out[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff)
  }
  return out
}

export const MAX_TAG_SECONDS = 6

/**
 * Gets a producer tag ready to lay over a preview: mixed to mono, silence
 * trimmed from both ends, cut to 6 s with a short fade, peak set to `level`.
 */
export function prepareTag(channels: Float32Array[], sampleRate: number, level = 0.5): Float32Array {
  const length = channels[0]?.length ?? 0
  const mono = new Float32Array(length)
  for (const channel of channels) for (let i = 0; i < length; i++) mono[i] = (mono[i] ?? 0) + (channel[i] ?? 0) / channels.length
  const threshold = 0.01
  let start = 0
  while (start < length && Math.abs(mono[start] ?? 0) < threshold) start++
  let end = length
  while (end > start && Math.abs(mono[end - 1] ?? 0) < threshold) end--
  const trimmed = mono.slice(start, Math.min(end, start + Math.round(MAX_TAG_SECONDS * sampleRate)))
  let peak = 0
  for (const s of trimmed) peak = Math.max(peak, Math.abs(s))
  if (peak === 0) return new Float32Array(0)
  const gain = level / peak
  const fade = Math.min(Math.round(0.02 * sampleRate), Math.floor(trimmed.length / 2))
  for (let i = 0; i < trimmed.length; i++) {
    const edge = Math.min(1, i / (fade || 1), (trimmed.length - 1 - i) / (fade || 1))
    trimmed[i] = (trimmed[i] ?? 0) * gain * Math.max(0, edge)
  }
  return trimmed
}

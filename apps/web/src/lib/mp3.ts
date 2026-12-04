// MP3 encoding with LAME (via @breezystack/lamejs, LGPL-3.0). Loaded only in
// the preview worker, as its own file, so it never weighs on the app itself.
import { Mp3Encoder } from '@breezystack/lamejs'
import { floatTo16 } from './watermark'

const FRAME = 1152

/** Encodes one or two channels of -1..1 samples to MP3 data chunks. */
export function encodeMp3Chunks(
  channels: Float32Array[],
  sampleRate: number,
  kbps = 128,
  onProgress?: (fraction: number) => void,
): Uint8Array[] {
  const left = channels[0]
  if (!left) throw new Error('No audio to encode')
  const right = channels[1]
  const encoder = new Mp3Encoder(right ? 2 : 1, sampleRate, kbps)
  const l16 = floatTo16(left)
  const r16 = right ? floatTo16(right) : undefined
  const chunks: Uint8Array[] = []
  const step = Math.max(FRAME, Math.floor(l16.length / 100 / FRAME) * FRAME)
  for (let i = 0; i < l16.length; i += FRAME) {
    const out = encoder.encodeBuffer(l16.subarray(i, i + FRAME), r16?.subarray(i, i + FRAME))
    if (out.length) chunks.push(new Uint8Array(out))
    if (onProgress && i % step === 0) onProgress(i / l16.length)
  }
  const end = encoder.flush()
  if (end.length) chunks.push(new Uint8Array(end))
  onProgress?.(1)
  return chunks
}

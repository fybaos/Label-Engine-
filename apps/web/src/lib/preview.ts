// Makes the watermarked MP3 preview in the browser. The full-quality file
// never leaves your computer; only the preview is uploaded.
import { addWatermark, bellSamples, MAX_TAG_SECONDS, prepareTag, PREVIEW_SAMPLE_RATE, tagTimes } from './watermark'

export interface Preview {
  blob: Blob
  seconds: number
}

const MAX_SECONDS = 20 * 60

export type PreviewStage = 'reading' | 'watermarking' | 'encoding'

async function decode(bytes: ArrayBuffer): Promise<AudioBuffer> {
  try {
    // Decoding through an offline context at 44.1 kHz also resamples 48k/96k files.
    return await new OfflineAudioContext(2, 1, PREVIEW_SAMPLE_RATE).decodeAudioData(bytes)
  } catch {
    throw new Error('That file can’t be read as audio here. Try a WAV, MP3, FLAC or M4A.')
  }
}

function channelsOf(decoded: AudioBuffer): Float32Array[] {
  // Copies, so the arrays can be handed to the worker.
  const channels = [decoded.getChannelData(0).slice()]
  if (decoded.numberOfChannels > 1) channels.push(decoded.getChannelData(1).slice())
  return channels
}

/** Your producer tag, ready to lay over previews (from its public address). */
export async function loadTag(url: string): Promise<Float32Array> {
  const response = await fetch(url)
  if (!response.ok) throw new Error('Your producer tag couldn’t be loaded. Try again, or remove it on the rate card page.')
  const decoded = await decode(await response.arrayBuffer())
  return prepareTag(channelsOf(decoded), decoded.sampleRate)
}

/**
 * Decodes the file, lays the watermark over it (your producer tag if you have
 * one, otherwise the bell), and encodes a 128 kbps MP3.
 */
export async function makePreview(
  file: File,
  onProgress?: (stage: PreviewStage, fraction: number) => void,
  tag?: Float32Array | null,
): Promise<Preview> {
  onProgress?.('reading', 0)
  const decoded = await decode(await file.arrayBuffer())
  if (decoded.duration > MAX_SECONDS) throw new Error('Previews are for songs up to 20 minutes long.')

  onProgress?.('watermarking', 0)
  const channels = channelsOf(decoded)
  const mark = tag && tag.length ? tag : bellSamples(decoded.sampleRate)
  addWatermark(channels, decoded.sampleRate, mark, tagTimes(decoded.duration))

  onProgress?.('encoding', 0)
  const chunks = await encodeInWorker(channels, decoded.sampleRate, (f) => onProgress?.('encoding', f))
  return { blob: new Blob(chunks as BlobPart[], { type: 'audio/mpeg' }), seconds: Math.round(decoded.duration * 100) / 100 }
}

/** Turns an uploaded voice tag into a small, trimmed MP3 to keep. */
export async function makeTagFile(file: File): Promise<Preview> {
  const decoded = await decode(await file.arrayBuffer())
  if (decoded.duration > 30) throw new Error('A producer tag should be a few seconds long. Trim it to under 6 seconds.')
  const tag = prepareTag(channelsOf(decoded), decoded.sampleRate, 0.9)
  if (!tag.length) throw new Error('That file is silent.')
  const chunks = await encodeInWorker([tag], decoded.sampleRate, () => undefined)
  return {
    blob: new Blob(chunks as BlobPart[], { type: 'audio/mpeg' }),
    seconds: Math.round((tag.length / decoded.sampleRate) * 100) / 100,
  }
}

export { MAX_TAG_SECONDS }

function encodeInWorker(channels: Float32Array[], sampleRate: number, onProgress: (fraction: number) => void, kbps = 128): Promise<Uint8Array[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./previewWorker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (event: MessageEvent<{ type: string; value?: number; chunks?: Uint8Array[]; message?: string }>) => {
      const message = event.data
      if (message.type === 'progress') onProgress(message.value ?? 0)
      else if (message.type === 'done') {
        worker.terminate()
        resolve(message.chunks ?? [])
      } else if (message.type === 'error') {
        worker.terminate()
        reject(new Error(message.message ?? 'The preview couldn’t be made.'))
      }
    }
    worker.onerror = () => {
      worker.terminate()
      reject(new Error('The preview couldn’t be made in this browser. Try Chrome, Edge, Safari or Firefox.'))
    }
    worker.postMessage(
      { channels, sampleRate, kbps },
      channels.map((c) => c.buffer as ArrayBuffer),
    )
  })
}

/** Decodes any audio file the browser can read, at 44.1 kHz. */
export async function decodeAudioFile(file: File): Promise<{ channels: Float32Array[]; sampleRate: number; duration: number }> {
  const decoded = await decode(await file.arrayBuffer())
  if (decoded.duration > MAX_SECONDS) throw new Error('Files up to 20 minutes long only.')
  return { channels: channelsOf(decoded), sampleRate: decoded.sampleRate, duration: decoded.duration }
}

/** Encodes samples to a full-quality MP3 (320 kbps by default) off the main thread. */
export async function encodeMp3(channels: Float32Array[], sampleRate: number, kbps = 320, onProgress?: (fraction: number) => void): Promise<Blob> {
  const copies = channels.map((c) => c.slice())
  const chunks = await encodeInWorker(copies, sampleRate, onProgress ?? (() => undefined), kbps)
  return new Blob(chunks as BlobPart[], { type: 'audio/mpeg' })
}

/** "3:21" */
export function formatSeconds(seconds: number | null | undefined): string {
  if (!seconds || !Number.isFinite(seconds)) return ''
  const total = Math.round(seconds)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

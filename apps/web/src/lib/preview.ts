// Makes the watermarked MP3 preview in the browser. The full-quality file
// never leaves your computer; only the preview is uploaded.
import { addWatermark, bellSamples, PREVIEW_SAMPLE_RATE, tagTimes } from './watermark'

export interface Preview {
  blob: Blob
  seconds: number
}

const MAX_SECONDS = 20 * 60

export type PreviewStage = 'reading' | 'watermarking' | 'encoding'

/** Decodes the file, lays the bell over it, and encodes a 128 kbps MP3. */
export async function makePreview(
  file: File,
  onProgress?: (stage: PreviewStage, fraction: number) => void,
): Promise<Preview> {
  onProgress?.('reading', 0)
  const bytes = await file.arrayBuffer()
  let decoded: AudioBuffer
  try {
    // Decoding through an offline context at 44.1 kHz also resamples 48k/96k files.
    decoded = await new OfflineAudioContext(2, 1, PREVIEW_SAMPLE_RATE).decodeAudioData(bytes)
  } catch {
    throw new Error('That file can’t be read as audio here. Try a WAV, MP3, FLAC or M4A.')
  }
  if (decoded.duration > MAX_SECONDS) throw new Error('Previews are for songs up to 20 minutes long.')

  onProgress?.('watermarking', 0)
  // Copies, so the arrays can be handed to the worker.
  const channels = [decoded.getChannelData(0).slice()]
  if (decoded.numberOfChannels > 1) channels.push(decoded.getChannelData(1).slice())
  addWatermark(channels, decoded.sampleRate, bellSamples(decoded.sampleRate), tagTimes(decoded.duration))

  onProgress?.('encoding', 0)
  const chunks = await encodeInWorker(channels, decoded.sampleRate, (f) => onProgress?.('encoding', f))
  return { blob: new Blob(chunks as BlobPart[], { type: 'audio/mpeg' }), seconds: Math.round(decoded.duration * 100) / 100 }
}

function encodeInWorker(channels: Float32Array[], sampleRate: number, onProgress: (fraction: number) => void): Promise<Uint8Array[]> {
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
      { channels, sampleRate, kbps: 128 },
      channels.map((c) => c.buffer as ArrayBuffer),
    )
  })
}

/** "3:21" */
export function formatSeconds(seconds: number | null | undefined): string {
  if (!seconds || !Number.isFinite(seconds)) return ''
  const total = Math.round(seconds)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

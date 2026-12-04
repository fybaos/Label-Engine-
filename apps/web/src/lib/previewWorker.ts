// Runs off the main thread: turns watermarked samples into an MP3.
import { encodeMp3Chunks } from './mp3'

interface EncodeRequest {
  channels: Float32Array[]
  sampleRate: number
  kbps: number
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<EncodeRequest>) => void) | null
  postMessage: (message: unknown, transfer?: Transferable[]) => void
}

scope.onmessage = (event) => {
  const { channels, sampleRate, kbps } = event.data
  try {
    let last = 0
    const chunks = encodeMp3Chunks(channels, sampleRate, kbps, (fraction) => {
      if (fraction - last >= 0.02 || fraction === 1) {
        last = fraction
        scope.postMessage({ type: 'progress', value: fraction })
      }
    })
    scope.postMessage({ type: 'done', chunks }, chunks.map((c) => c.buffer as ArrayBuffer))
  } catch (error) {
    scope.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}

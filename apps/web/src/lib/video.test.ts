import { describe, expect, it } from 'vitest'
import { higgsfieldBody, IMAGE_TO_VIDEO, isRequestId, readStatus, readVideoAsk, TEXT_TO_VIDEO } from './video'

const STORAGE = 'https://abc.supabase.co'
const ART = `${STORAGE}/storage/v1/object/public/artwork/org/rel.jpg`

describe('readVideoAsk', () => {
  it('takes a plain ask', () => {
    expect(readVideoAsk({ prompt: ' A dance ', duration: 5, aspect_ratio: '9:16' }, STORAGE)).toEqual({ prompt: 'A dance', duration: 5, aspect_ratio: '9:16' })
  })
  it('refuses bad lengths, shapes and empty words', () => {
    expect(readVideoAsk({ prompt: 'x', duration: 7, aspect_ratio: '9:16' }, STORAGE)).toBeNull()
    expect(readVideoAsk({ prompt: 'x', duration: 5, aspect_ratio: '4:5' }, STORAGE)).toBeNull()
    expect(readVideoAsk({ prompt: '  ', duration: 5, aspect_ratio: '9:16' }, STORAGE)).toBeNull()
    expect(readVideoAsk({ prompt: 'x'.repeat(2000), duration: 5, aspect_ratio: '9:16' }, STORAGE)).toBeNull()
  })
  it('only takes a start picture from the label’s own public storage', () => {
    expect(readVideoAsk({ prompt: 'x', duration: 5, aspect_ratio: '1:1', image_url: ART }, STORAGE)?.image_url).toBe(ART)
    expect(readVideoAsk({ prompt: 'x', duration: 5, aspect_ratio: '1:1', image_url: 'https://evil.example/a.jpg' }, STORAGE)).toBeNull()
    expect(readVideoAsk({ prompt: 'x', duration: 5, aspect_ratio: '1:1', image_url: `${STORAGE}/rest/v1/secrets` }, STORAGE)).toBeNull()
    expect(readVideoAsk({ prompt: 'x', duration: 5, aspect_ratio: '1:1', image_url: ART.replace('https', 'http') }, STORAGE)).toBeNull()
  })
})

describe('higgsfieldBody', () => {
  it('uses text-to-video with sound off', () => {
    const { path, body } = higgsfieldBody({ prompt: 'p', duration: 10, aspect_ratio: '16:9' })
    expect(path).toBe(TEXT_TO_VIDEO)
    expect(body).toEqual({ prompt: 'p', duration: 10, aspect_ratio: '16:9', resolution: '720p', generate_audio: false })
  })
  it('uses image-to-video when there is a start picture', () => {
    const { path, body } = higgsfieldBody({ prompt: 'p', duration: 5, aspect_ratio: '9:16', image_url: ART })
    expect(path).toBe(IMAGE_TO_VIDEO)
    expect(body.image_url).toBe(ART)
  })
})

describe('readStatus and isRequestId', () => {
  it('reads a finished video', () => {
    expect(readStatus({ status: 'completed', video: { url: 'https://cdn.example/v.mp4' } })).toEqual({ status: 'completed', url: 'https://cdn.example/v.mp4' })
  })
  it('reads one still going, and ignores non-https links', () => {
    expect(readStatus({ status: 'in_progress' })).toEqual({ status: 'in_progress', url: null })
    expect(readStatus({ status: 'completed', video: { url: 'http://x/v.mp4' } })?.url).toBeNull()
    expect(readStatus({ status: 'weird' })).toBeNull()
  })
  it('checks request ids', () => {
    expect(isRequestId('d7e6c0f3-6699-4f6c-bb45-2ad7fd9158ff')).toBe(true)
    expect(isRequestId('../../secrets')).toBe(false)
  })
})

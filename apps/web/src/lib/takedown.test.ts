import { describe, expect, it } from 'vitest'
import { noticeText, shortHash } from './takedown'

describe('takedown notices', () => {
  it('names the work, the address and leaves the signature to the sender', () => {
    const text = noticeText({ rightsHolder: 'Fyba Records', contactName: '', work: 'Hawt Of It', infringingUrl: 'https://youtu.be/x', kind: 'leak' })
    expect(text).toContain('"Hawt Of It", owned or controlled by Fyba Records')
    expect(text).toContain('Infringing material: https://youtu.be/x')
    expect(text).toContain('[Your name]')
  })

  it('words impersonation differently', () => {
    expect(noticeText({ rightsHolder: 'Fyba', contactName: 'L', work: '', infringingUrl: 'https://x.com/f', kind: 'impersonation' })).toContain(
      'pretending to be Fyba',
    )
  })

  it('shortens hashes', () => {
    expect(shortHash('a'.repeat(60) + 'b9f0')).toBe('aaaaaa…b9f0')
  })
})

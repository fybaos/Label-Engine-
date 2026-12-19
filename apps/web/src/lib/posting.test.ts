import { describe, expect, it } from 'vitest'
import { captionLength, captionProblems, hashtags } from './posting'

describe('captions', () => {
  it('counts an emoji as one character', () => {
    expect(captionLength('Out now 🔥')).toBe(9)
  })

  it('flags platforms the caption is too long for', () => {
    const long = 'x'.repeat(300)
    expect(captionProblems(long, ['instagram', 'x', 'x'])).toEqual([{ platform: 'x', over: 20 }])
    expect(captionProblems('short', ['x'])).toEqual([])
  })

  it('finds hashtags once each', () => {
    expect(hashtags('#Dancehall vibes #dancehall #Reggae2027 #')).toEqual(['#Dancehall', '#Reggae2027'])
  })
})

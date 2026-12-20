import { describe, expect, it } from 'vitest'
import { blastText, draftBlast, personalise, unsubscribePage } from './blast'

describe('fan email', () => {
  it('puts in the fan’s first name, or "there"', () => {
    expect(personalise('Hi {name},', 'Keisha Brown')).toBe('Hi Keisha,')
    expect(personalise('Hi {NAME},', null)).toBe('Hi there,')
  })
  it('ends every email with why they got it and their own unsubscribe link', () => {
    const text = blastText('Out now', 'Andre', 'Fyba', 'https://app.test/u/abc')
    expect(text).toContain('signed up for Fyba')
    expect(text).toContain('Unsubscribe: https://app.test/u/abc')
  })
  it('drafts a release-day email', () => {
    const d = draftBlast({ artist: 'Fyba', title: 'Hawt Of It', link: 'https://app.test/l/hawt', releaseDate: '2027-01-09' })
    expect(d.subject).toBe('Hawt Of It is out')
    expect(d.body).toContain('{name}')
    expect(d.body).toContain('https://app.test/l/hawt')
  })
  it('asks before unsubscribing, and escapes names', () => {
    expect(unsubscribePage({ state: 'ask', artist: null })).toContain('<form method="post">')
    const done = unsubscribePage({ state: 'done', artist: '<b>X</b>' })
    expect(done).not.toContain('<b>X</b>')
    expect(done).not.toContain('<form')
  })
})

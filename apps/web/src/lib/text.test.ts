import { describe, expect, it } from 'vitest'
import { friendlyError, isValidEmail, isValidSlug, slugify } from './text'

describe('slugify', () => {
  it('makes a link-safe short name', () => {
    expect(slugify('Fyba Records')).toBe('fyba-records')
    expect(slugify('  Riddim & Ting!! ')).toBe('riddim-ting')
    expect(slugify('Café Sónico')).toBe('cafe-sonico')
  })
  it('produces names the database accepts', () => {
    for (const name of ['Fyba Records', 'A1 Sound', 'X'.repeat(200), 'Big Yard Music Group Ltd.']) {
      const slug = slugify(name)
      expect(isValidSlug(slug)).toBe(true)
    }
  })
  it('can come out empty for names with no letters or digits', () => {
    expect(slugify('!!!')).toBe('')
    expect(isValidSlug('')).toBe(false)
  })
})

describe('isValidEmail', () => {
  it('accepts normal addresses and rejects junk', () => {
    expect(isValidEmail('fyba@example.com')).toBe(true)
    expect(isValidEmail(' fyba@example.com ')).toBe(true)
    expect(isValidEmail('fyba@')).toBe(false)
    expect(isValidEmail('not an email')).toBe(false)
  })
})

describe('friendlyError', () => {
  it('passes through messages our database writes for people', () => {
    expect(friendlyError({ message: 'The label needs at least one admin' })).toBe('The label needs at least one admin')
  })
  it('translates technical failures', () => {
    expect(friendlyError(new TypeError('Failed to fetch'))).toMatch(/connection/)
    expect(friendlyError({ message: 'permission denied for table memberships' })).toBe('Your role can’t make that change.')
    expect(friendlyError({ message: 'new row violates row-level security policy for table "tasks"' })).toMatch(/access/)
    expect(friendlyError({ message: 'JWT expired' })).toMatch(/Sign in again/)
    expect(friendlyError(null)).toMatch(/try again/)
  })
})

import { describe, expect, it } from 'vitest'
import { canDecide, canDeleteTask, canEditTask } from './roles'
import type { ArtistMember } from './types'

const ME = 'me'
const managing: ArtistMember[] = [{ artist_id: 'artist-1', user_id: ME, relationship: 'manager' }]
const onTeam: ArtistMember[] = [{ artist_id: 'artist-1', user_id: ME, relationship: 'team' }]

describe('canDecide (mirrors decide_approval)', () => {
  it('lets admins decide anything', () => {
    expect(canDecide('label_admin', { artist_id: null }, [])).toBe(true)
  })
  it('lets a manager decide only for artists they manage', () => {
    expect(canDecide('artist_manager', { artist_id: 'artist-1' }, managing)).toBe(true)
    expect(canDecide('artist_manager', { artist_id: 'artist-2' }, managing)).toBe(false)
    expect(canDecide('artist_manager', { artist_id: 'artist-1' }, onTeam)).toBe(false)
  })
  it('never lets artists, street team or compliance decide', () => {
    for (const role of ['signed_artist', 'street_team', 'compliance_legal', 'collaborator'] as const) {
      expect(canDecide(role, { artist_id: 'artist-1' }, managing)).toBe(false)
    }
  })
})

describe('task permissions (mirror the tasks policies)', () => {
  const task = { assigned_to: 'someone', created_by: 'someone', artist_id: 'artist-1' }
  it('allows the assignee, the creator, the artist’s manager and admins to edit', () => {
    expect(canEditTask('street_team', { ...task, assigned_to: ME }, ME, [])).toBe(true)
    expect(canEditTask('signed_artist', { ...task, created_by: ME }, ME, [])).toBe(true)
    expect(canEditTask('artist_manager', task, ME, managing)).toBe(true)
    expect(canEditTask('label_admin', task, ME, [])).toBe(true)
    expect(canEditTask('street_team', task, ME, onTeam)).toBe(false)
  })
  it('allows only admins and the creator to delete', () => {
    expect(canDeleteTask('label_admin', task, ME)).toBe(true)
    expect(canDeleteTask('artist_manager', task, ME)).toBe(false)
    expect(canDeleteTask('signed_artist', { created_by: ME }, ME)).toBe(true)
  })
})

import type { AppRole, Approval, ArtistMember, ArtistRelationship, Task } from './types'

export const ROLE_ORDER: AppRole[] = [
  'label_admin',
  'artist_manager',
  'signed_artist',
  'collaborator',
  'street_team',
  'compliance_legal',
]

export const ROLE_LABELS: Record<AppRole, string> = {
  label_admin: 'Label admin',
  artist_manager: 'Artist manager',
  signed_artist: 'Artist',
  collaborator: 'Collaborator',
  street_team: 'Street team',
  compliance_legal: 'Compliance and legal',
}

export const ROLE_HELP: Record<AppRole, string> = {
  label_admin: 'Runs the label: the team, every artist and every decision.',
  artist_manager: 'Looks after the artists they are assigned and decides for them.',
  signed_artist: 'Works on their own artist profile and its tasks.',
  collaborator: 'Works on the tasks and artists they are given.',
  street_team: 'Gets assigned tasks for the artists they promote.',
  compliance_legal: 'Can read everything, including the change history. Changes nothing.',
}

export const RELATIONSHIP_LABELS: Record<ArtistRelationship, string> = {
  self: 'The artist',
  manager: 'Manager',
  team: 'Team',
}

export function canManageTeam(role: AppRole): boolean {
  return role === 'label_admin'
}

export function canAddArtists(role: AppRole): boolean {
  return role === 'label_admin' || role === 'artist_manager'
}

export function managesArtist(role: AppRole, artistId: string | null, myLinks: readonly ArtistMember[]): boolean {
  if (role === 'label_admin') return true
  if (role !== 'artist_manager' || !artistId) return false
  return myLinks.some((l) => l.artist_id === artistId && l.relationship === 'manager')
}

export function canDecide(role: AppRole, approval: Pick<Approval, 'artist_id'>, myLinks: readonly ArtistMember[]): boolean {
  return managesArtist(role, approval.artist_id, myLinks)
}

/** Mirrors the tasks_update policy, so the UI only offers edits that will work. */
export function canEditTask(
  role: AppRole,
  task: Pick<Task, 'assigned_to' | 'created_by' | 'artist_id'>,
  me: string,
  myLinks: readonly ArtistMember[],
): boolean {
  return (
    role === 'label_admin' ||
    task.assigned_to === me ||
    task.created_by === me ||
    managesArtist(role, task.artist_id, myLinks)
  )
}

export function canDeleteTask(role: AppRole, task: Pick<Task, 'created_by'>, me: string): boolean {
  return role === 'label_admin' || task.created_by === me
}

/** The studio desk (prices, clients, money) is run by label admins. */
export function canRunStudio(role: AppRole): boolean {
  return role === 'label_admin'
}

/** Compliance can read the studio desk too. */
export function canSeeStudio(role: AppRole): boolean {
  return role === 'label_admin' || role === 'compliance_legal'
}

/** Royalty statements and the books: everyone but street team and collaborators. RLS narrows what each sees. */
export function canSeeMoney(role: AppRole): boolean {
  return role === 'label_admin' || role === 'compliance_legal' || role === 'artist_manager' || role === 'signed_artist'
}

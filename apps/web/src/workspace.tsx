import { createContext, useContext } from 'react'
import { db, rows } from './lib/supabase'
import type { AppRole, Artist, ArtistMember, Membership, Organization, Profile } from './lib/types'

export interface Member {
  user_id: string
  role: AppRole
  name: string
  email: string | null
}

export interface WorkspaceValue {
  org: Organization
  orgs: Organization[]
  me: { id: string; email: string; role: AppRole }
  members: Member[]
  artists: Artist[]
  /** Every artist-access row this person may see (admins see all of them). */
  links: ArtistMember[]
  /** This person's own artist-access rows. */
  myLinks: ArtistMember[]
  /** Reload team, artists and access after a change. */
  reload: () => void
  /** Reload the list of labels (after renaming or creating one). */
  reloadOrgs: () => void
  switchOrg: (orgId: string) => void
  memberName: (userId: string | null | undefined) => string
  artistById: Map<string, Artist>
}

const WorkspaceContext = createContext<WorkspaceValue | null>(null)

export const WorkspaceProvider = WorkspaceContext.Provider

export function useWorkspace(): WorkspaceValue {
  const value = useContext(WorkspaceContext)
  if (!value) throw new Error('useWorkspace must be used inside a label workspace')
  return value
}

export function personName(profile: Pick<Profile, 'stage_name' | 'display_name' | 'email'> | undefined): string {
  return profile?.stage_name?.trim() || profile?.display_name?.trim() || profile?.email || 'Someone'
}

export interface OrgData {
  members: Member[]
  artists: Artist[]
  links: ArtistMember[]
}

/** Team, artists and access for one label. RLS decides what comes back. */
export async function loadOrgData(orgId: string): Promise<OrgData> {
  const client = db()
  const [membershipResult, artistResult] = await Promise.all([
    client.from('memberships').select('org_id, user_id, role').eq('org_id', orgId),
    client.from('artists').select('id, org_id, name, is_label_brand, home_country').eq('org_id', orgId).order('name'),
  ])
  const memberships = rows<Membership>(membershipResult)
  const artists = rows<Artist>(artistResult)

  const userIds = memberships.map((m) => m.user_id)
  const artistIds = artists.map((a) => a.id)
  const [profileResult, linkResult] = await Promise.all([
    userIds.length
      ? client.from('profiles').select('id, email, display_name, stage_name, phone').in('id', userIds)
      : Promise.resolve({ data: [], error: null }),
    artistIds.length
      ? client.from('artist_members').select('artist_id, user_id, relationship').in('artist_id', artistIds)
      : Promise.resolve({ data: [], error: null }),
  ])
  const profiles = new Map(rows<Profile>(profileResult).map((p) => [p.id, p]))
  const members = memberships
    .map((m) => {
      const profile = profiles.get(m.user_id)
      return { user_id: m.user_id, role: m.role, name: personName(profile), email: profile?.email ?? null }
    })
    .sort((a, b) => a.name.localeCompare(b.name))

  return { members, artists, links: rows<ArtistMember>(linkResult) }
}

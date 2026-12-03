// Row shapes, matching supabase/migrations/20261202000001_foundation.sql.

export type AppRole =
  | 'label_admin'
  | 'artist_manager'
  | 'signed_artist'
  | 'collaborator'
  | 'street_team'
  | 'compliance_legal'

export type ArtistRelationship = 'self' | 'manager' | 'team'
export type TaskStatus = 'open' | 'in_progress' | 'waiting' | 'done' | 'cancelled'
export type TaskPriority = 'low' | 'normal' | 'high' | 'urgent'
export type ApprovalStatus = 'pending' | 'approved' | 'rejected'

export interface Organization {
  id: string
  name: string
  slug: string
  base_currency: string
  home_timezone: string
  created_at: string
}

export interface Membership {
  org_id: string
  user_id: string
  role: AppRole
}

export interface Profile {
  id: string
  email: string | null
  display_name: string | null
  stage_name: string | null
  phone: string | null
}

export interface Artist {
  id: string
  org_id: string
  name: string
  is_label_brand: boolean
  home_country: string | null
}

export interface ArtistMember {
  artist_id: string
  user_id: string
  relationship: ArtistRelationship
}

export interface Task {
  id: string
  org_id: string
  artist_id: string | null
  title: string
  details: string | null
  status: TaskStatus
  priority: TaskPriority
  due_at: string | null
  assigned_to: string | null
  created_by: string | null
  source: 'manual' | 'rule' | 'agent'
  created_at: string
  completed_at: string | null
}

export interface Approval {
  id: string
  org_id: string
  artist_id: string | null
  kind: string
  summary: string
  status: ApprovalStatus
  requested_by: string | null
  requested_by_agent: string | null
  created_at: string
}

export const TASK_COLUMNS =
  'id, org_id, artist_id, title, details, status, priority, due_at, assigned_to, created_by, source, created_at, completed_at'
export const APPROVAL_COLUMNS =
  'id, org_id, artist_id, kind, summary, status, requested_by, requested_by_agent, created_at'

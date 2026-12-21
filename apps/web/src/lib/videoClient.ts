// The app's side of AI video: asks this site's worker, which holds the
// Higgsfield keys. Finished videos are fetched through the worker so the
// meme maker can draw on them.
import { useEffect, useState } from 'react'
import { isDemo } from '../demo/demo'
import { NotSetUp } from './api'
import { db } from './supabase'
import type { VideoLength, VideoShape, VideoState } from './video'

export type VideoSetup = 'checking' | 'ready' | 'off'

export function useVideoSetup(): VideoSetup {
  const [setup, setSetup] = useState<VideoSetup>(isDemo() ? 'off' : 'checking')
  useEffect(() => {
    if (isDemo()) return
    let live = true
    fetch('/api/video/setup')
      .then((r) => (r.ok ? (r.json() as Promise<{ ready?: boolean }>) : { ready: false }))
      .then((s) => {
        if (live) setSetup(s.ready ? 'ready' : 'off')
      })
      .catch(() => {
        if (live) setSetup('off')
      })
    return () => {
      live = false
    }
  }, [])
  return setup
}

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  if (isDemo()) throw new NotSetUp()
  const { data } = await db().auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error('Sign in again first.')
  const response = await fetch(path, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` } })
  if (!response.ok) {
    const answer = (await response.json().catch(() => ({}))) as { error?: string }
    if (answer.error === 'not_set_up') throw new NotSetUp()
    throw new Error(answer.error ?? 'That didn’t work. Try again.')
  }
  return response
}

export async function startVideo(ask: { prompt: string; duration: VideoLength; aspect_ratio: VideoShape; image_url?: string }): Promise<string> {
  const response = await call('/api/video', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ask) })
  return ((await response.json()) as { id: string }).id
}

export async function videoStatus(id: string): Promise<{ status: VideoState; ready: boolean }> {
  return (await (await call(`/api/video/${id}`)).json()) as { status: VideoState; ready: boolean }
}

export async function videoFile(id: string): Promise<File> {
  const blob = await (await call(`/api/video/${id}/file`)).blob()
  return new File([blob], `fyba-${id.slice(0, 8)}.mp4`, { type: 'video/mp4' })
}

// A finished video handed to the meme maker (files can't go in the address).
let handed: File | null = null
export function handToMemes(file: File) {
  handed = file
}
export function takeHanded(): File | null {
  const file = handed
  handed = null
  return file
}

// The label's recent videos, kept on this device. Higgsfield keeps the files 7 days.
export interface VideoJob {
  id: string
  prompt: string
  at: number
  status: VideoState
}
const KEEP_DAYS = 7
const jobsKey = (org: string) => `fyba-os.videos.${org}`

export function loadJobs(org: string): VideoJob[] {
  try {
    const list = JSON.parse(window.localStorage.getItem(jobsKey(org)) ?? '[]') as VideoJob[]
    const cutoff = Date.now() - KEEP_DAYS * 86_400_000
    return Array.isArray(list) ? list.filter((j) => j && typeof j.id === 'string' && j.at > cutoff).slice(0, 20) : []
  } catch {
    return []
  }
}

export function saveJobs(org: string, jobs: VideoJob[]) {
  try {
    window.localStorage.setItem(jobsKey(org), JSON.stringify(jobs.slice(0, 20)))
  } catch {
    // full or private: the list just won't be remembered
  }
}

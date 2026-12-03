// Writes an ImportPlan to the database. Safe to run again: releases are
// matched by UPC, recordings by ISRC, artists and people by name, so a second
// run only adds what is still missing.

import type { CatalogData } from './catalog'
import type { ImportPlan } from './symphonic'
import { db, ok, rows, value } from './supabase'
import type { Artist } from './types'

const key = (name: string) => name.trim().toLowerCase()

export interface ImportResult {
  artists: number
  releases: number
  tracks: number
}

export async function runSymphonicImport(
  plan: ImportPlan,
  ctx: { orgId: string; data: CatalogData; artists: Pick<Artist, 'id' | 'name'>[] },
  onProgress: (message: string) => void,
): Promise<ImportResult> {
  const client = db()
  const result: ImportResult = { artists: 0, releases: 0, tracks: 0 }
  const artistIds = new Map(ctx.artists.map((a) => [key(a.name), a.id]))
  const partyIds = new Map(ctx.data.parties.map((p) => [key(p.name), p.id]))
  const recordingIds = new Map(ctx.data.recordings.filter((r) => r.isrc).map((r) => [r.isrc as string, r.id]))
  const releaseIds = new Map(ctx.data.releases.filter((r) => r.upc).map((r) => [r.upc as string, r.id]))
  const links = new Set(ctx.data.tracks.map((t) => `${t.release_id}:${t.recording_id}`))
  const lastTrack = new Map<string, number>()
  for (const t of ctx.data.tracks) lastTrack.set(t.release_id, Math.max(lastTrack.get(t.release_id) ?? 0, t.track_number))

  for (const [index, artist] of plan.newArtists.entries()) {
    if (artistIds.has(key(artist.name))) continue
    onProgress(`Adding artist ${index + 1} of ${plan.newArtists.length}: ${artist.name}`)
    const id = value<string>(
      await client.rpc('create_artist', {
        p_org: ctx.orgId,
        p_name: artist.name,
        p_is_label_brand: artist.isLabelBrand,
        p_home_country: null,
      }),
    )
    artistIds.set(key(artist.name), id)
    result.artists++
  }

  const artistId = (name: string) => {
    const id = artistIds.get(key(name))
    if (!id) throw new Error(`Couldn’t find the artist ${name}.`)
    return id
  }

  const partyFor = async (name: string) => {
    const existing = partyIds.get(key(name))
    if (existing) return existing
    const id = rows<{ id: string }>(await client.from('parties').insert({ org_id: ctx.orgId, name }).select('id'))[0]?.id
    if (!id) throw new Error(`Couldn’t add ${name} to your people.`)
    partyIds.set(key(name), id)
    return id
  }

  const totalTracks = plan.releases.reduce((n, r) => n + r.tracks.length, 0)
  let done = 0
  for (const release of plan.releases) {
    let releaseId = releaseIds.get(release.upc)
    if (!releaseId) {
      onProgress(`Adding release: ${release.title}`)
      releaseId = rows<{ id: string }>(
        await client
          .from('releases')
          .insert({
            org_id: ctx.orgId,
            artist_id: artistId(release.releaseArtist),
            title: release.title,
            version: release.version,
            release_type: release.type,
            status: 'live',
            upc: release.upc,
            catalog_number: release.catalogNumber,
            label_name: release.labelName,
            distributor: 'Symphonic',
          })
          .select('id'),
      )[0]?.id
      if (!releaseId) throw new Error(`Couldn’t add ${release.title}.`)
      releaseIds.set(release.upc, releaseId)
      result.releases++
    }

    for (const track of release.tracks) {
      done++
      onProgress(`Adding track ${done} of ${totalTracks}: ${track.title}`)
      let recordingId = recordingIds.get(track.isrc)
      if (!recordingId) {
        const trackArtist = artistId(track.primaryArtist)
        const workId = rows<{ id: string }>(
          await client.from('works').insert({ org_id: ctx.orgId, artist_id: trackArtist, title: track.title }).select('id'),
        )[0]?.id
        recordingId = rows<{ id: string }>(
          await client
            .from('recordings')
            .insert({
              org_id: ctx.orgId,
              artist_id: trackArtist,
              work_id: workId ?? null,
              title: track.title,
              version: track.version,
              isrc: track.isrc,
            })
            .select('id'),
        )[0]?.id
        if (!recordingId) throw new Error(`Couldn’t add the track ${track.title}.`)
        recordingIds.set(track.isrc, recordingId)
        result.tracks++
        for (const name of track.featured) {
          const partyId = await partyFor(name)
          ok(
            await client
              .from('credits')
              .insert({ org_id: ctx.orgId, recording_id: recordingId, party_id: partyId, role: 'featured_artist' }),
          )
        }
      }
      const link = `${releaseId}:${recordingId}`
      if (!links.has(link)) {
        const number = (lastTrack.get(releaseId) ?? 0) + 1
        ok(
          await client
            .from('release_tracks')
            .insert({ org_id: ctx.orgId, release_id: releaseId, recording_id: recordingId, track_number: number }),
        )
        lastTrack.set(releaseId, number)
        links.add(link)
      }
    }
  }
  return result
}

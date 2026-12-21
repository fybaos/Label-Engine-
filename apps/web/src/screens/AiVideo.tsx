// AI video with Higgsfield: describe a scene (or start from the release
// artwork), get a short clip, then take it into the meme maker to add the
// song and words. Uses the label's own Higgsfield credits. Nothing is posted.
import { useEffect, useRef, useState } from 'react'
import { Download, Laugh, Sparkles } from 'lucide-react'
import { BackLink, Button, ErrorNote, Field, PageHeader } from '../components/ui'
import { NotSetUp } from '../lib/api'
import { artworkPublicUrl } from '../lib/artwork'
import { useLoad } from '../lib/hooks'
import { db, rows } from '../lib/supabase'
import { DONE_STATES, MAX_VIDEO_PROMPT, VIDEO_IDEAS, VIDEO_LENGTHS, VIDEO_SHAPES, type VideoLength, type VideoShape } from '../lib/video'
import { handToMemes, loadJobs, saveJobs, startVideo, useVideoSetup, videoFile, videoStatus, type VideoJob } from '../lib/videoClient'
import { useWorkspace } from '../workspace'

interface ReleaseArt {
  id: string
  title: string
  artwork_path: string | null
}

const SHAPE_NAMES: Record<VideoShape, string> = { '9:16': 'Tall', '1:1': 'Square', '16:9': 'Wide' }
const POLL_MS = 6000

export function AiVideoScreen() {
  const { org } = useWorkspace()
  const setup = useVideoSetup()
  const art = useLoad<ReleaseArt[]>(
    async () =>
      rows<ReleaseArt>(
        await db().from('releases').select('id, title, artwork_path').eq('org_id', org.id).not('artwork_path', 'is', null).order('release_date', { ascending: false, nullsFirst: true }).limit(50),
      ),
    org.id,
  )
  const [prompt, setPrompt] = useState('')
  const [length, setLength] = useState<VideoLength>(5)
  const [shape, setShape] = useState<VideoShape>('9:16')
  const [startFrom, setStartFrom] = useState('')
  const [jobs, setJobs] = useState<VideoJob[]>(() => loadJobs(org.id))
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [previews, setPreviews] = useState<Record<string, string>>({})
  const previewsRef = useRef(previews)
  previewsRef.current = previews

  useEffect(() => {
    saveJobs(org.id, jobs)
  }, [org.id, jobs])

  // Free the preview files when the screen closes.
  useEffect(() => {
    return () => {
      for (const url of Object.values(previewsRef.current)) URL.revokeObjectURL(url)
    }
  }, [])

  // Check unfinished videos every few seconds until each one is done.
  const waiting = jobs.filter((j) => !DONE_STATES.includes(j.status)).map((j) => j.id)
  const waitingKey = waiting.join(',')
  useEffect(() => {
    if (!waitingKey || setup !== 'ready') return
    let live = true
    const check = async () => {
      for (const id of waitingKey.split(',')) {
        try {
          const s = await videoStatus(id)
          if (live) setJobs((all) => all.map((j) => (j.id === id ? { ...j, status: s.status } : j)))
        } catch {
          // try again on the next round
        }
      }
    }
    void check()
    const timer = window.setInterval(() => void check(), POLL_MS)
    return () => {
      live = false
      window.clearInterval(timer)
    }
  }, [waitingKey, setup])

  async function make() {
    const text = prompt.trim()
    if (!text) return
    setError(null)
    setBusy('make')
    try {
      const release = art.data?.find((r) => r.id === startFrom)
      const image_url = artworkPublicUrl(release?.artwork_path) ?? undefined
      const id = await startVideo({ prompt: text, duration: length, aspect_ratio: shape, image_url })
      setJobs((all) => [{ id, prompt: text, at: Date.now(), status: 'queued' as const }, ...all].slice(0, 20))
      setPrompt('')
    } catch (e) {
      setError(e instanceof NotSetUp ? 'Add your Higgsfield keys first.' : e instanceof Error ? e.message : 'That didn’t work.')
    } finally {
      setBusy(null)
    }
  }

  async function fetchFile(id: string): Promise<File | null> {
    setError(null)
    try {
      const file = await videoFile(id)
      if (!previews[id]) setPreviews((p) => ({ ...p, [id]: URL.createObjectURL(file) }))
      return file
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The video couldn’t be fetched.')
      return null
    }
  }

  async function toMeme(id: string) {
    setBusy(id)
    const file = await fetchFile(id)
    setBusy(null)
    if (!file) return
    handToMemes(file)
    window.location.hash = '#/memes'
  }

  async function download(id: string) {
    setBusy(id)
    const file = await fetchFile(id)
    setBusy(null)
    if (!file) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(file)
    a.download = file.name
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
  }

  return (
    <div>
      <BackLink href="#/memes">Memes</BackLink>
      <PageHeader title="AI video">Describe a scene. Higgsfield makes the clip, then add your song and words.</PageHeader>

      {setup === 'off' ? <SetupSteps /> : null}

      <div className="card space-y-4 p-5">
        <Field label="What happens in the video">
          <textarea
            className="input min-h-28"
            value={prompt}
            maxLength={MAX_VIDEO_PROMPT}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="A packed dancehall session at night, slow motion, lights flashing"
          />
        </Field>
        <div className="flex flex-wrap gap-2">
          {VIDEO_IDEAS.map((idea) => (
            <button key={idea} type="button" className="chip" onClick={() => setPrompt(idea)}>
              {idea.split(',')[0]}
            </button>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div role="group" aria-label="Length">
            <p className="mb-1.5 text-sm font-semibold">Length</p>
            <div className="flex gap-2">
              {VIDEO_LENGTHS.map((n) => (
                <button key={n} type="button" className="chip" aria-pressed={length === n} onClick={() => setLength(n)}>
                  {n}s
                </button>
              ))}
            </div>
          </div>
          <div role="group" aria-label="Shape">
            <p className="mb-1.5 text-sm font-semibold">Shape</p>
            <div className="flex gap-2">
              {VIDEO_SHAPES.map((s) => (
                <button key={s} type="button" className="chip" aria-pressed={shape === s} onClick={() => setShape(s)}>
                  {SHAPE_NAMES[s]}
                </button>
              ))}
            </div>
          </div>
          <Field label="Start from artwork">
            <select className="input" value={startFrom} onChange={(e) => setStartFrom(e.target.value)}>
              <option value="">No, words only</option>
              {(art.data ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" busy={busy === 'make'} disabled={!prompt.trim() || setup !== 'ready'} onClick={() => void make()}>
            <Sparkles size={16} aria-hidden="true" /> Make video
          </Button>
          <span className="text-sm text-muted">Uses your Higgsfield credits.</span>
        </div>
        <ErrorNote message={error} />
      </div>

      {jobs.length ? (
        <section className="mt-8">
          <h2 className="text-[0.9375rem]">Your videos</h2>
          <p className="mt-1 text-sm text-faint">Higgsfield keeps them for 7 days. Download the ones you want to keep.</p>
          <ul className="mt-3 space-y-3">
            {jobs.map((j) => (
              <li key={j.id} className="card p-4">
                {previews[j.id] ? <video src={previews[j.id]} className="mb-3 max-h-80 rounded-lg" controls playsInline muted loop /> : null}
                <p className="line-clamp-2 text-sm">{j.prompt}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {j.status === 'completed' ? (
                    <>
                      <Button variant="primary" busy={busy === j.id} onClick={() => void toMeme(j.id)}>
                        <Laugh size={16} aria-hidden="true" /> Make a meme
                      </Button>
                      <Button busy={busy === j.id} onClick={() => void download(j.id)}>
                        <Download size={16} aria-hidden="true" /> Download
                      </Button>
                    </>
                  ) : (
                    <span className="text-sm text-muted">{STATE_WORDS[j.status]}</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

const STATE_WORDS: Record<VideoJob['status'], string> = {
  queued: 'Waiting to start…',
  in_progress: 'Making it…',
  completed: 'Ready',
  failed: 'Higgsfield couldn’t make this one. Try other words.',
  nsfw: 'Higgsfield blocked this one for its content rules.',
  canceled: 'Cancelled.',
}

function SetupSteps() {
  return (
    <div className="card mb-6 p-5 text-sm">
      <p className="font-semibold">Connect Higgsfield</p>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted">
        <li>Sign in at console.higgsfield.ai and create an API key. You get a key ID and a secret.</li>
        <li>In Cloudflare, open Workers & Pages → fyba-os → Settings → Variables and secrets.</li>
        <li>Add two secrets, HIGGSFIELD_API_KEY_ID and HIGGSFIELD_API_KEY_SECRET, then deploy.</li>
      </ol>
    </div>
  )
}

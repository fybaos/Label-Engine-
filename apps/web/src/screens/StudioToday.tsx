import { useMemo } from 'react'
import { Dot, SectionTitle } from '../components/ui'
import { bundleJobs, studioAgenda } from '../lib/studio'
import { useStudioData } from '../lib/studioData'

/** The studio's part of Today: sessions coming up and jobs waiting on you. */
export function StudioToday({ now, timeZone }: { now: Date; timeZone: string }) {
  const studio = useStudioData()
  const items = useMemo(
    () => (studio.data ? studioAgenda(bundleJobs(studio.data), now, timeZone) : []),
    [studio.data, now, timeZone],
  )
  if (!items.length) return null
  return (
    <section className="mb-8">
      <SectionTitle
        title="Studio"
        count={items.length}
        action={
          <a href="#/studio" className="text-sm font-medium text-muted hover:text-ink">
            Open the desk
          </a>
        }
      />
      <ul className="rows">
        {items.slice(0, 8).map((item) => (
          <li key={item.key}>
            <a href={`#/studio/${item.jobId}`} className="-mx-2 flex items-start gap-3 rounded-lg px-2 py-3 hover:bg-hover">
              <span className="mt-2">
                <Dot tone={item.tone} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{item.title}</span>
                <span className="block text-sm text-muted">{item.detail}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}

import { useMemo, useState, type ReactNode } from 'react'
import { BackLink, Button, Dot, Empty, ErrorNote, Loading, Note, PageHeader, SectionTitle, type DotTone } from '../components/ui'
import { formatIsrc, type CatalogData } from '../lib/catalog'
import { aggregateEarnings, type EarningsSummary } from '../lib/earnings'
import { useAction, useLoad } from '../lib/hooks'
import { insights, judgeMonth, monthLabel, platformRates, shiftMonth, trend, type Insight, type Overview, type SongCountry, type SongTotal } from '../lib/insights'
import { countryName } from '../lib/launch'
import { formatMoney } from '../lib/money'
import { formatDay } from '../lib/studio'
import { db, ok, rows, value } from '../lib/supabase'
import { readSymphonicEarnings } from '../lib/symphonic'
import { addDays, dayKey, deviceTimeZone, endOfDayISO } from '../lib/time'
import { useWorkspace } from '../workspace'

interface StatImport {
  id: string
  file_name: string | null
  first_month: string | null
  last_month: string | null
  row_count: number
  units: number
  revenue: number
  status: string
  finished_at: string | null
}

interface NumbersData {
  all: Overview
  range: Overview | null
  countries: SongCountry[]
  judge: string | null
  imports: StatImport[]
}

type Range = '12m' | 'all'

const plays = (n: number) => new Intl.NumberFormat('en-US').format(Math.round(n))
const usd = (dollars: number) => formatMoney(Math.round(dollars * 100), 'USD')

function useNumbers(range: Range) {
  const { org } = useWorkspace()
  return useLoad<NumbersData>(async () => {
    const client = db()
    const all = value<Overview>(await client.rpc('stats_overview', { p_org: org.id }))
    const judge = judgeMonth(all)
    const from = judge ? `${shiftMonth(judge, -11)}-01` : null
    const [range12, countries, imports] = await Promise.all([
      range === '12m' && from ? client.rpc('stats_overview', { p_org: org.id, p_from: from }) : Promise.resolve(null),
      judge ? client.rpc('stats_song_countries', { p_org: org.id, p_month: `${judge}-01` }) : Promise.resolve(null),
      client
        .from('stat_imports')
        .select('id, file_name, first_month, last_month, row_count, units, revenue, status, finished_at')
        .eq('org_id', org.id)
        .order('created_at', { ascending: false }),
    ])
    return {
      all,
      range: range12 ? value<Overview>(range12) : null,
      countries: countries ? (value<SongCountry[]>(countries) ?? []) : [],
      judge,
      imports: rows(imports),
    }
  }, `${org.id}:${range}`)
}

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="mt-10">
      <SectionTitle title={title} action={aside} />
      <div className="mt-2">{children}</div>
    </section>
  )
}

function Figure({ label, value: figure, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="rounded-xl bg-sunken px-4 py-3">
      <p className="text-sm text-muted">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{figure}</p>
      {detail ? <p className="text-xs text-muted">{detail}</p> : null}
    </div>
  )
}

export function NumbersPage({ data }: { data: CatalogData }) {
  const { me } = useWorkspace()
  const [range, setRange] = useState<Range>('12m')
  const [importing, setImporting] = useState(false)
  const numbers = useNumbers(range)
  const isAdmin = me.role === 'label_admin'

  const byIsrc = useMemo(() => new Map(data.recordings.filter((r) => r.isrc).map((r) => [r.isrc as string, r])), [data.recordings])
  const titleOf = (song: SongTotal) => {
    const recording = (song.recording_id && data.recordings.find((r) => r.id === song.recording_id)) || byIsrc.get(song.isrc)
    return recording ? `${recording.title}${recording.version ? ` (${recording.version})` : ''}` : formatIsrc(song.isrc)
  }

  return (
    <div>
      <BackLink href="#/catalog">Catalog</BackLink>
      <PageHeader title="Numbers">
        {numbers.data?.judge
          ? `Plays and earnings from your Symphonic reports. Trends are judged on ${monthLabel(numbers.data.judge)}, the newest month that's fully reported.`
          : 'Plays and earnings from your Symphonic reports, by song, platform and country.'}
      </PageHeader>

      {isAdmin && !importing ? (
        <div>
          <Button variant="quiet" onClick={() => setImporting(true)}>
            Load a Symphonic report
          </Button>
        </div>
      ) : null}
      {importing ? (
        <ImportReport
          onDone={(loaded) => {
            setImporting(false)
            if (loaded) numbers.reload()
          }}
        />
      ) : null}

      {!numbers.data ? (
        numbers.error ? (
          <ErrorNote message={numbers.error} />
        ) : (
          <Loading label="Adding up your numbers" />
        )
      ) : numbers.data.all.months.length === 0 ? (
        <div className="mt-6">
          <Empty title="No numbers yet">
            {isAdmin
              ? 'In Symphonic, download an Earnings Report as a CSV (the longer the range, the better), then load it here. Loading a newer report later replaces the months it covers.'
              : 'A label admin loads the reports from Symphonic. Your songs’ numbers show up here once they do.'}
          </Empty>
        </div>
      ) : (
        <Report numbers={numbers.data} range={range} setRange={setRange} titleOf={titleOf} />
      )}
    </div>
  )
}

function Report({
  numbers,
  range,
  setRange,
  titleOf,
}: {
  numbers: NumbersData
  range: Range
  setRange: (r: Range) => void
  titleOf: (song: SongTotal) => string
}) {
  const view = range === '12m' && numbers.range ? numbers.range : numbers.all
  const total = view.months.reduce((a, m) => ({ units: a.units + m.units, revenue: a.revenue + m.revenue }), { units: 0, revenue: 0 })
  const found = useMemo(
    () => (numbers.judge ? insights(numbers.all, numbers.countries, numbers.judge, titleOf) : []),
    [numbers, titleOf],
  )
  const rates = platformRates(view.platforms)

  return (
    <>
      <div className="seg mt-6 w-fit" role="group" aria-label="Time range">
        <button type="button" aria-pressed={range === '12m'} onClick={() => setRange('12m')}>
          Last 12 months
        </button>
        <button type="button" aria-pressed={range === 'all'} onClick={() => setRange('all')}>
          All time
        </button>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Figure label="Plays" value={plays(total.units)} />
        <Figure label="Earnings" value={usd(total.revenue)} />
        <Figure label="Per 1,000 plays" value={total.units ? usd((total.revenue / total.units) * 1000) : '–'} />
        <Figure label="Songs" value={String(view.songs.length)} />
      </div>

      <Section title="What’s moving" aside={found.length ? <span className="text-sm text-muted">{found.length}</span> : null}>
        {found.length ? (
          <ul className="grid gap-3">
            {found.map((insight) => (
              <InsightCard key={insight.key} insight={insight} />
            ))}
          </ul>
        ) : (
          <p className="text-muted">
            Nothing unusual in {numbers.judge ? monthLabel(numbers.judge) : 'the latest month'}: no song or country jumped or dropped
            sharply. Check back after the next report.
          </p>
        )}
      </Section>

      <Section title="Songs">
        <SongTable songs={view.songs.slice(0, 25)} judge={numbers.judge} titleOf={titleOf} />
        {view.songs.length > 25 ? <p className="mt-2 text-sm text-muted">Showing the 25 busiest of {view.songs.length}.</p> : null}
      </Section>

      <div className="grid gap-x-10 sm:grid-cols-2">
        <Section title="Platforms">
          <ul className="rows">
            {rates.slice(0, 12).map((r) => (
              <li key={r.platform} className="py-2.5">
                <div className="flex justify-between gap-3 text-[0.9375rem]">
                  <span className="truncate font-medium">{r.platform}</span>
                  <span className="tabular-nums">{usd(r.revenue)}</span>
                </div>
                <p className="flex justify-between gap-3 text-sm text-muted">
                  <span className="tabular-nums">{plays(r.units)} plays</span>
                  <span className="tabular-nums">{r.perThousand !== null ? `${usd(r.perThousand)} per 1,000` : ''}</span>
                </p>
              </li>
            ))}
          </ul>
        </Section>
        <Section title="Countries">
          <ul className="rows">
            {view.countries.slice(0, 12).map((c) => (
              <li key={c.country} className="flex justify-between gap-3 py-2.5 text-[0.9375rem]">
                <span className="truncate">{countryName(c.country)}</span>
                <span className="whitespace-nowrap text-sm tabular-nums text-muted">
                  {plays(c.units)} plays, {usd(c.revenue)}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      </div>

      <Reports imports={numbers.imports} unmatched={numbers.all.unmatched} />
    </>
  )
}

function SongTable({ songs, judge, titleOf }: { songs: SongTotal[]; judge: string | null; titleOf: (song: SongTotal) => string }) {
  return (
    <ul className="rows">
      {songs.map((song) => {
        const t = judge ? trend(song.series, judge) : null
        let tone: DotTone = 'none'
        let change = ''
        if (t && t.before >= 50) {
          const ratio = t.last / t.before
          if (ratio >= 1.5) {
            tone = 'green'
            change = `up ${ratio >= 10 ? Math.round(ratio) : ratio.toFixed(1)}×`
          } else if (ratio <= 0.5) {
            tone = 'red'
            change = `down ${Math.round((1 - ratio) * 100)}%`
          }
        }
        return (
          <li key={song.isrc} className="flex items-center gap-3 py-2.5">
            <Dot tone={tone} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{titleOf(song)}</span>
              <span className="block text-sm text-muted">
                {plays(song.units)} plays{change ? `, ${change} lately` : ''}
                {!song.recording_id ? '. Not in your catalog yet' : ''}
              </span>
            </span>
            <span className="tabular-nums">{usd(song.revenue)}</span>
          </li>
        )
      })}
    </ul>
  )
}

function InsightCard({ insight }: { insight: Insight }) {
  const { org } = useWorkspace()
  const action = useAction()
  const [added, setAdded] = useState(false)
  const tone: DotTone = insight.kind === 'hot_country' || insight.kind === 'growing' ? 'green' : insight.kind === 'stalled' ? 'red' : 'amber'

  async function addToToday() {
    const timeZone = deviceTimeZone()
    const today = dayKey(new Date(), timeZone)
    const done = await action.run(async () => {
      ok(
        await db()
          .from('tasks')
          .insert(
            insight.fixes.map((title, i) => ({
              org_id: org.id,
              artist_id: insight.artistId,
              title: title.slice(0, 200),
              details: `${insight.title}. ${insight.detail}`.slice(0, 4000),
              due_at: endOfDayISO(addDays(today, (i + 1) * 2), timeZone),
            })),
          ),
      )
    })
    if (done) setAdded(true)
  }

  return (
    <li className="rounded-xl border border-line p-4">
      <p className="flex items-start gap-2 font-medium">
        <span className="mt-2">
          <Dot tone={tone} />
        </span>
        {insight.title}
      </p>
      <p className="mt-1 text-[0.9375rem] text-muted">{insight.detail}</p>
      <ul className="mt-3 grid gap-1 text-[0.9375rem]">
        {insight.fixes.map((fix) => (
          <li key={fix} className="flex gap-2">
            <span aria-hidden="true" className="text-faint">
              –
            </span>
            {fix}
          </li>
        ))}
      </ul>
      <div className="mt-3">
        {added ? (
          <Note>On Today, spread over the next week.</Note>
        ) : (
          <Button variant="quiet" busy={action.busy} onClick={() => void addToToday()}>
            Add these to Today
          </Button>
        )}
      </div>
      <ErrorNote message={action.error} />
    </li>
  )
}

function Reports({ imports, unmatched }: { imports: StatImport[]; unmatched: number }) {
  const { me, org } = useWorkspace()
  const action = useAction()
  const [matched, setMatched] = useState<number | null>(null)
  if (!imports.length && !unmatched) return null
  return (
    <Section title="Reports loaded">
      {imports.length ? (
        <ul className="rows">
          {imports.map((i) => (
            <li key={i.id} className="flex flex-wrap justify-between gap-x-4 py-2.5 text-[0.9375rem]">
              <span className="min-w-0 truncate">{i.file_name ?? 'Symphonic report'}</span>
              <span className="text-sm text-muted">
                {i.status !== 'done'
                  ? 'Didn’t finish loading. Load it again.'
                  : `${i.first_month && i.last_month ? `${monthLabel(i.first_month.slice(0, 7))} to ${monthLabel(i.last_month.slice(0, 7))}, ` : ''}${plays(i.units)} plays${i.finished_at ? `, loaded ${formatDay(i.finished_at.slice(0, 10))}` : ''}`}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {unmatched ? (
        <div className="mt-3">
          <p className="text-sm text-muted">
            {unmatched} song{unmatched === 1 ? '' : 's'} in the reports {unmatched === 1 ? 'isn’t' : 'aren’t'} in your catalog yet. Run
            Import from Symphonic in Catalog to add {unmatched === 1 ? 'it' : 'them'}, then match the numbers to them.
          </p>
          {me.role === 'label_admin' ? (
            <Button
              variant="ghost"
              busy={action.busy}
              onClick={async () => {
                let n = 0
                const done = await action.run(async () => {
                  n = value<number>(await db().rpc('match_stats', { p_org: org.id }))
                })
                if (done) setMatched(n)
              }}
            >
              Match numbers to songs
            </Button>
          ) : null}
          {matched !== null ? <Note>{matched ? `Matched ${plays(matched)} rows. Reload to see them.` : 'Nothing new to match yet.'}</Note> : null}
          <ErrorNote message={action.error} />
        </div>
      ) : null}
    </Section>
  )
}

function ImportReport({ onDone }: { onDone: (loaded: boolean) => void }) {
  const { org } = useWorkspace()
  const action = useAction()
  const [file, setFile] = useState<File | null>(null)
  const [summary, setSummary] = useState<EarningsSummary | null>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const [result, setResult] = useState<string | null>(null)

  async function read(f: File) {
    setFile(f)
    setSummary(null)
    setResult(null)
    await action.run(async () => {
      const records = readSymphonicEarnings(await f.text())
      const s = aggregateEarnings(records)
      if (!s.rows.length) throw new Error('This report has no lines with plays in it.')
      setSummary(s)
    })
  }

  async function load() {
    if (!summary || !file) return
    const done = await action.run(async () => {
      const client = db()
      setProgress('Clearing the months this report covers…')
      const importId = value<string>(
        await client.rpc('start_stat_import', { p_org: org.id, p_file_name: file.name, p_periods: summary.periods }),
      )
      const size = 1000
      for (let i = 0; i < summary.rows.length; i += size) {
        setProgress(`Loading ${plays(Math.min(i + size, summary.rows.length))} of ${plays(summary.rows.length)} rows…`)
        ok(await client.from('track_stats').insert(summary.rows.slice(i, i + size).map((r) => ({ ...r, org_id: org.id, import_id: importId }))))
      }
      setProgress('Matching songs…')
      const finished = value<{ rows: number; matched_rows: number; unmatched_songs: number }>(
        await client.rpc('finish_stat_import', { p_import: importId }),
      )
      setResult(
        `Loaded ${plays(finished.rows)} rows. ${plays(finished.matched_rows)} matched songs in your catalog${
          finished.unmatched_songs ? `; ${finished.unmatched_songs} song${finished.unmatched_songs === 1 ? ' isn’t' : 's aren’t'} in it yet` : ''
        }.`,
      )
    })
    setProgress(null)
    if (done) onDone(true)
  }

  return (
    <div className="mt-4 grid gap-4 rounded-xl border border-line p-4">
      <div>
        <p className="font-medium">Load a Symphonic earnings report</p>
        <p className="mt-1 text-sm text-muted">
          In Symphonic, download an Earnings Report as a CSV. Loading a report again replaces the months it covers, so nothing is counted twice.
        </p>
      </div>
      <input
        className="input"
        type="file"
        accept=".csv,text/csv"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void read(f)
        }}
      />
      {summary ? (
        <p className="text-[0.9375rem]">
          {summary.periods.length} monthly report{summary.periods.length === 1 ? '' : 's'}: {plays(summary.units)} plays and {usd(summary.revenue)},
          in {plays(summary.rows.length)} rows.
          {summary.skipped ? ` ${summary.skipped} lines without a month were left out.` : ''}
        </p>
      ) : null}
      {progress ? (
        <p className="text-sm text-muted" role="status">
          {progress}
        </p>
      ) : null}
      {result ? <Note>{result}</Note> : null}
      <ErrorNote message={action.error} />
      <div className="flex gap-2">
        <Button variant="primary" busy={action.busy} disabled={!summary} onClick={() => void load()}>
          Load it
        </Button>
        <Button variant="ghost" onClick={() => onDone(false)} disabled={action.busy}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

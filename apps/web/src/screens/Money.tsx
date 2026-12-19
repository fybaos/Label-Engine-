// Phase 6, money: artist deals, the ledger, royalty statements and payouts.
// Every figure on a statement is worked out by the database
// (private.statement_figures); this screen asks for it, shows it and offers
// only the steps the access rules allow.
import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Printer } from 'lucide-react'
import { ArtistChip, BackLink, Button, Empty, ErrorNote, Field, Loading, Note, PageHeader, SectionTitle } from '../components/ui'
import { useAction, useLoad } from '../lib/hooks'
import { CURRENCIES, formatMoney, moneyInput, parseMoney } from '../lib/money'
import {
  CATEGORY_LABELS,
  DEAL_COLUMNS,
  FREQUENCY_LABELS,
  KIND_LABELS,
  LEDGER_COLUMNS,
  STATEMENT_COLUMNS,
  ledgerNet,
  monthStart,
  owedOnStatement,
  parsePercent,
  parseRate,
  periodLabel,
  reversedIds,
  statementLabel,
  suggestPeriod,
  type ArtistBalance,
  type ArtistDeal,
  type DealFrequency,
  type LedgerCategory,
  type LedgerEntry,
  type RoyaltyStatement,
} from '../lib/royalties'
import { formatDay } from '../lib/studio'
import { db, ok, rows, value } from '../lib/supabase'
import { dayKey, deviceTimeZone } from '../lib/time'
import { canSeeMoney } from '../lib/roles'
import { useWorkspace } from '../workspace'

interface MoneyData {
  deals: ArtistDeal[]
  ledger: LedgerEntry[]
  statements: RoyaltyStatement[]
  balances: ArtistBalance[]
}

function useMoneyData() {
  const { org, me } = useWorkspace()
  return useLoad<MoneyData>(async () => {
    const client = db()
    const seesBooks = me.role !== 'signed_artist'
    const [deals, ledger, statements, balances] = await Promise.all([
      client.from('artist_deals').select(DEAL_COLUMNS).eq('org_id', org.id),
      seesBooks
        ? client.from('ledger_entries').select(LEDGER_COLUMNS).eq('org_id', org.id).order('occurred_on', { ascending: false }).order('created_at', { ascending: false }).limit(2000)
        : Promise.resolve({ data: [], error: null }),
      client.from('royalty_statements').select(STATEMENT_COLUMNS).eq('org_id', org.id).order('period_start', { ascending: false }),
      seesBooks ? client.rpc('artist_balances', { p_org: org.id }) : Promise.resolve({ data: [], error: null }),
    ])
    return {
      deals: rows<ArtistDeal>(deals),
      ledger: rows<LedgerEntry>(ledger),
      statements: rows<RoyaltyStatement>(statements),
      balances: rows<ArtistBalance>(balances),
    }
  }, `${org.id}:${me.role}`)
}

export function MoneyScreen({ params }: { params: string[] }) {
  const { me } = useWorkspace()
  const money = useMoneyData()
  if (!canSeeMoney(me.role)) {
    return <Empty title="Money is for the label’s admins, managers and artists">Ask a label admin if you need a figure from it.</Empty>
  }
  if (!money.data) return money.error ? <ErrorNote message={money.error} /> : <Loading label="Opening the books" />
  if (params[0] === 'statement' && params[1]) {
    return <StatementPage statementId={params[1]} data={money.data} reload={money.reload} loading={money.loading} />
  }
  return <Overview data={money.data} reload={money.reload} />
}

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-10">
      <SectionTitle title={title} action={aside} />
      <div className="mt-2">{children}</div>
    </section>
  )
}

function Amount({ label, value: amount, strong = false, hint }: { label: string; value: string; strong?: boolean; hint?: string }) {
  return (
    <div className={`flex items-baseline justify-between gap-6 ${strong ? 'font-semibold' : ''}`}>
      <dt className={strong ? '' : 'text-muted'}>
        {label}
        {hint ? <span className="block text-xs font-normal text-faint">{hint}</span> : null}
      </dt>
      <dd className="tabular-nums">{amount}</dd>
    </div>
  )
}

function today(): string {
  return dayKey(new Date(), deviceTimeZone())
}

// -----------------------------------------------------------------------------
// Overview
// -----------------------------------------------------------------------------
function Overview({ data, reload }: { data: MoneyData; reload: () => void }) {
  const { me, org, artists } = useWorkspace()
  const admin = me.role === 'label_admin'
  const artistOnly = me.role === 'signed_artist'
  const base = org.base_currency
  const net = ledgerNet(data.ledger)
  const balances = data.balances.filter((b) => b.unrecouped_minor || b.owed_minor || b.paid_minor)
  const owedTotal = data.balances.reduce((sum, b) => sum + b.owed_minor, 0)

  return (
    <div>
      <PageHeader title="Money">
        {artistOnly
          ? 'Your royalty statements once the label approves them.'
          : `Artist deals, every amount in and out, and royalty statements built from your Symphonic numbers. Amounts are in ${base} unless shown otherwise.`}
      </PageHeader>

      {!artistOnly ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Figure label="Owed to artists on approved statements" value={formatMoney(owedTotal, base)} />
          <Figure label="Net from the ledger" value={`${net < 0 ? '-' : ''}${formatMoney(Math.abs(net), base)}`} detail="Income less expenses, advances and payouts." />
        </div>
      ) : null}

      {!artistOnly && balances.length ? (
        <Section title="Where each artist stands">
          <ul className="rows">
            {balances.map((b) => {
              const artist = artists.find((a) => a.id === b.artist_id)
              if (!artist) return null
              return (
                <li key={b.artist_id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
                  <ArtistChip artist={artist} className="flex-1 text-ink" />
                  <span className="text-sm text-muted tabular-nums">Unrecouped {formatMoney(b.unrecouped_minor, base)}</span>
                  <span className="text-sm tabular-nums">Owed {formatMoney(b.owed_minor, base)}</span>
                </li>
              )
            })}
          </ul>
        </Section>
      ) : null}

      <StatementsSection data={data} reload={reload} admin={admin} />
      {!artistOnly ? <LedgerSection data={data} reload={reload} admin={admin} /> : null}
      {!artistOnly ? <DealsSection data={data} reload={reload} admin={admin} /> : null}
    </div>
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

// -----------------------------------------------------------------------------
// Statements
// -----------------------------------------------------------------------------
function StatementsSection({ data, reload, admin }: { data: MoneyData; reload: () => void; admin: boolean }) {
  const { artistById } = useWorkspace()
  const [making, setMaking] = useState(false)
  return (
    <Section
      title="Royalty statements"
      aside={
        admin && !making && data.deals.length ? (
          <Button variant="ghost" onClick={() => setMaking(true)}>
            Make a statement
          </Button>
        ) : null
      }
    >
      {making ? <NewStatement data={data} onDone={(made) => (setMaking(false), made && reload())} /> : null}
      {data.statements.length === 0 ? (
        <p className="text-muted">
          {admin
            ? data.deals.length
              ? 'No statements yet. A statement takes the earnings from your Symphonic reports for a period, applies the artist’s share and recoups what they owe back.'
              : 'Set an artist’s royalty share under Deals first. Statements are worked out from it.'
            : 'No statements yet.'}
        </p>
      ) : (
        <ul className="rows">
          {data.statements.map((s) => {
            const artist = artistById.get(s.artist_id)
            const owed = owedOnStatement(s, data.ledger)
            return (
              <li key={s.id}>
                <a href={`#/money/statement/${s.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 hover:bg-hover">
                  <span className="w-16 text-sm font-medium tabular-nums">{statementLabel(s)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{periodLabel(s.period_start, s.period_end)}</span>
                    {artist ? <ArtistChip artist={artist} /> : null}
                  </span>
                  <span className="text-right">
                    <span className="block tabular-nums">{formatMoney(s.payable_minor, s.currency)}</span>
                    <span className={`block text-xs ${s.status === 'void' ? 'text-danger' : 'text-muted'}`}>
                      {s.status === 'draft' ? 'Draft, not approved' : s.status === 'void' ? 'Voided' : owed > 0 ? `${formatMoney(owed, s.currency)} to pay` : 'Paid'}
                    </span>
                  </span>
                </a>
              </li>
            )
          })}
        </ul>
      )}
    </Section>
  )
}

function NewStatement({ data, onDone }: { data: MoneyData; onDone: (made: boolean) => void }) {
  const { org, artistById } = useWorkspace()
  const action = useAction()
  const dealt = data.deals.map((d) => ({ deal: d, artist: artistById.get(d.artist_id) })).filter((x) => x.artist)
  const [artistId, setArtistId] = useState(dealt[0]?.deal.artist_id ?? '')
  const deal = data.deals.find((d) => d.artist_id === artistId)
  const last = data.statements
    .filter((s) => s.artist_id === artistId && s.status !== 'void')
    .sort((a, b) => b.period_end.localeCompare(a.period_end))[0]
  const suggested = deal ? suggestPeriod(deal.frequency, today(), last?.period_end ?? null) : null
  const [from, setFrom] = useState(suggested?.from ?? '')
  const [to, setTo] = useState(suggested?.to ?? '')
  const [rate, setRate] = useState('')
  const [source, setSource] = useState('')
  const needsRate = org.base_currency !== 'USD'

  function pickArtist(id: string) {
    setArtistId(id)
    const d = data.deals.find((x) => x.artist_id === id)
    const l = data.statements.filter((s) => s.artist_id === id && s.status !== 'void').sort((a, b) => b.period_end.localeCompare(a.period_end))[0]
    if (d) {
      const next = suggestPeriod(d.frequency, today(), l?.period_end ?? null)
      setFrom(next.from)
      setTo(next.to)
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const start = monthStart(from)
    const end = monthStart(to)
    if (!artistId) return action.setError('Pick an artist.')
    if (!start || !end || start > end) return action.setError('Pick the first month, then the last.')
    const fx = needsRate ? parseRate(rate) : 1
    if (needsRate && (!fx || !source.trim())) {
      return action.setError(`Your earnings come in US dollars. Give the rate from 1 USD to ${org.base_currency} and where it came from.`)
    }
    let id = ''
    const made = await action.run(async () => {
      id = value<string>(
        await db().rpc('create_royalty_statement', {
          p_artist: artistId,
          p_from: start,
          p_to: end,
          p_fx_rate: needsRate ? fx : null,
          p_fx_source: needsRate ? source.trim() : null,
        }),
      )
    })
    if (made) {
      onDone(true)
      window.location.hash = `/money/statement/${id}`
    }
  }

  return (
    <form onSubmit={submit} className="mb-4 grid gap-4 rounded-xl bg-sunken p-4">
      <Field label="Artist">
        <select className="input" value={artistId} onChange={(e) => pickArtist(e.target.value)}>
          {dealt.map(({ deal: d, artist }) => (
            <option key={d.artist_id} value={d.artist_id}>
              {artist!.name} ({d.royalty_percent}%)
            </option>
          ))}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="First month">
          <input className="input" type="month" value={from} onChange={(e) => setFrom(e.target.value)} required />
        </Field>
        <Field label="Last month">
          <input className="input" type="month" value={to} onChange={(e) => setTo(e.target.value)} required />
        </Field>
      </div>
      {needsRate ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`1 USD in ${org.base_currency}`} hint="Locked on the statement once you approve it.">
            <input className="input" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="e.g. 157.80" />
          </Field>
          <Field label="Where the rate came from" hint="For example: Bank of Jamaica, 31 Mar 2026.">
            <input className="input" value={source} onChange={(e) => setSource(e.target.value)} maxLength={120} />
          </Field>
        </div>
      ) : null}
      <p className="text-sm text-muted">
        It starts as a draft. Nothing reaches the artist until you check it and approve it.
      </p>
      <ErrorNote message={action.error} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" busy={action.busy}>
          Make the draft
        </Button>
        <Button variant="ghost" onClick={() => onDone(false)}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function StatementPage({ statementId, data, reload, loading }: { statementId: string; data: MoneyData; reload: () => void; loading: boolean }) {
  const { me, artistById } = useWorkspace()
  const statement = data.statements.find((s) => s.id === statementId)
  if (!statement) {
    if (loading) return <Loading label="Opening the statement" />
    return (
      <div>
        <BackLink href="#/money">Money</BackLink>
        <Empty title="This statement isn’t here">It may have been deleted, or it isn’t yours to see.</Empty>
      </div>
    )
  }
  const admin = me.role === 'label_admin'
  const artist = artistById.get(statement.artist_id)
  const c = statement.currency
  const payouts = data.ledger.filter((e) => e.kind === 'payout' && e.statement_id === statement.id)
  const gone = reversedIds(data.ledger)
  const owed = owedOnStatement(statement, data.ledger)
  const usdNote = c === 'USD' ? undefined : `US$${statement.earnings_usd.toFixed(2)} at ${statement.fx_rate} ${c} per USD${statement.fx_source ? ` (${statement.fx_source})` : ''}`

  return (
    <div>
      <div className="print:hidden">
        <BackLink href="#/money">Money</BackLink>
      </div>
      <PageHeader title={`${statementLabel(statement)}: ${periodLabel(statement.period_start, statement.period_end)}`}>
        {artist?.name ?? 'Artist'}.{' '}
        {statement.status === 'draft'
          ? 'Draft. The artist can’t see it until it’s approved.'
          : statement.status === 'void'
            ? `Voided: ${statement.void_reason ?? 'no reason given'}.`
            : `Approved ${statement.approved_at ? formatDay(statement.approved_at.slice(0, 10), true) : ''}.`}
      </PageHeader>

      <div className="flex flex-wrap gap-2 print:hidden">
        <button type="button" className="btn btn-ghost" onClick={() => window.print()}>
          <Printer size={16} aria-hidden="true" /> Print or save as PDF
        </button>
      </div>

      <section className="mt-8">
        <dl className="grid max-w-md gap-1.5 text-[0.9375rem]">
          <Amount label="Earnings from your distributor" value={formatMoney(statement.earnings_minor, c)} hint={usdNote} />
          <Amount label={`Artist share (${statement.royalty_percent}%)`} value={formatMoney(statement.artist_share_minor, c)} />
          <Amount label="Owed back at the start" value={formatMoney(statement.opening_unrecouped_minor, c)} />
          <Amount label="Recouped this period" value={`-${formatMoney(statement.recouped_minor, c)}`} />
          <Amount label="Still owed back" value={formatMoney(statement.closing_unrecouped_minor, c)} />
          <Amount label="Payable to the artist" value={formatMoney(statement.payable_minor, c)} strong />
          {statement.status === 'approved' ? <Amount label="Still to pay" value={formatMoney(owed, c)} /> : null}
        </dl>
      </section>

      <Section title="Earnings by song">
        {statement.lines.length ? (
          <ul className="rows">
            {statement.lines.map((line, i) => (
              <li key={`${line.isrc ?? ''}-${i}`} className="flex items-center gap-4 py-2">
                <span className="min-w-0 flex-1 truncate">{line.title}</span>
                <span className="text-sm text-muted tabular-nums">{new Intl.NumberFormat('en-US').format(line.units)} plays</span>
                <span className="w-24 text-right tabular-nums">US${Number(line.revenue).toFixed(2)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">No earnings for this artist in this period. Load the Symphonic reports on the Numbers page first.</p>
        )}
      </Section>

      <Section title="Recoupable costs in this period">
        {statement.costs.length ? (
          <ul className="rows">
            {statement.costs.map((cost) => (
              <li key={cost.id} className="flex items-center gap-4 py-2">
                <span className="w-20 text-sm text-muted">{formatDay(cost.on)}</span>
                <span className="min-w-0 flex-1 truncate">
                  {cost.description} <span className="text-sm text-muted">({CATEGORY_LABELS[cost.category]})</span>
                </span>
                <span className="tabular-nums">{formatMoney(cost.amount_minor, cost.currency)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">None in this period.</p>
        )}
      </Section>

      {admin ? <StatementActions statement={statement} owed={owed} reload={reload} /> : null}

      {payouts.length ? (
        <Section title="Payouts">
          <ul className="rows">
            {payouts.map((p) => (
              <li key={p.id} className="flex items-center gap-4 py-2">
                <span className="w-20 text-sm text-muted">{formatDay(p.occurred_on)}</span>
                <span className="min-w-0 flex-1 truncate">
                  {p.reference ? `Ref ${p.reference}` : 'Payout'}
                  {gone.has(p.id) ? <span className="text-sm text-danger"> (reversed)</span> : null}
                </span>
                <span className={`tabular-nums ${gone.has(p.id) ? 'line-through text-faint' : ''}`}>{formatMoney(p.amount_minor, p.currency)}</span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <NoteBlock statement={statement} admin={admin} reload={reload} />
    </div>
  )
}

function StatementActions({ statement, owed, reload }: { statement: RoyaltyStatement; owed: number; reload: () => void }) {
  const action = useAction()
  const [done, setDone] = useState<string | null>(null)
  const [paying, setPaying] = useState(false)
  const [amount, setAmount] = useState(moneyInput(owed))
  const [paidOn, setPaidOn] = useState(today())
  const [reference, setReference] = useState('')
  const [voiding, setVoiding] = useState(false)
  const [reason, setReason] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  async function call(fn: string, args: Record<string, unknown>, message: string, after?: () => void) {
    setDone(null)
    const worked = await action.run(async () => {
      const result = await db().rpc(fn, args)
      if (result.error) throw result.error
    })
    if (worked) {
      setDone(message)
      after?.()
      reload()
    }
  }

  async function remove() {
    const removed = await action.run(async () => ok(await db().from('royalty_statements').delete().eq('id', statement.id)))
    if (removed) {
      window.location.hash = '/money'
      reload()
    }
  }

  async function pay(event: FormEvent) {
    event.preventDefault()
    const cents = parseMoney(amount)
    if (!cents) return action.setError('Enter the amount you paid.')
    await call('record_payout', { p_statement: statement.id, p_amount_minor: cents, p_paid_on: paidOn, p_reference: reference.trim() || null }, 'Payout recorded.', () => setPaying(false))
  }

  return (
    <Section title="What you can do" aside={null}>
      <div className="flex flex-wrap gap-2 print:hidden">
        {statement.status === 'draft' ? (
          <>
            <Button variant="primary" busy={action.busy} onClick={() => void call('approve_royalty_statement', { p_statement: statement.id }, 'Approved. The artist can now see it.')}>
              Approve
            </Button>
            <Button variant="quiet" busy={action.busy} onClick={() => void call('refresh_royalty_statement', { p_statement: statement.id }, 'Worked out again from today’s numbers.')}>
              Refresh the figures
            </Button>
            {confirmDelete ? (
              <>
                <Button variant="danger" busy={action.busy} onClick={() => void remove()}>
                  Delete the draft
                </Button>
                <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                  Keep it
                </Button>
              </>
            ) : (
              <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            )}
          </>
        ) : null}
        {statement.status === 'approved' && owed > 0 && !paying ? (
          <Button variant="primary" onClick={() => (setPaying(true), setAmount(moneyInput(owed)))}>
            Record a payout
          </Button>
        ) : null}
        {statement.status === 'approved' && !voiding ? (
          <Button variant="ghost" onClick={() => setVoiding(true)}>
            Void
          </Button>
        ) : null}
      </div>

      {paying ? (
        <form onSubmit={pay} className="mt-4 grid gap-4 rounded-xl bg-sunken p-4 print:hidden">
          <p className="text-sm text-muted">
            Record money you’ve already sent the artist. Fyba OS doesn’t send it for you.
          </p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={`Amount (${statement.currency})`}>
              <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <Field label="Paid on">
              <input className="input" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
            </Field>
            <Field label="Reference">
              <input className="input" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} />
            </Field>
          </div>
          <div className="flex gap-2">
            <Button type="submit" variant="primary" busy={action.busy}>
              Save the payout
            </Button>
            <Button variant="ghost" onClick={() => setPaying(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {voiding ? (
        <div className="mt-4 grid gap-3 rounded-xl bg-sunken p-4 print:hidden">
          <Field label="Why is it being voided?" hint="Kept on the statement. Its recoupment stops counting, and you can make a new one for the period.">
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </Field>
          <div className="flex gap-2">
            <Button
              variant="danger"
              busy={action.busy}
              onClick={() => void call('void_royalty_statement', { p_statement: statement.id, p_reason: reason }, 'Voided.', () => setVoiding(false))}
            >
              Void the statement
            </Button>
            <Button variant="ghost" onClick={() => setVoiding(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
      <div className="mt-3">
        <ErrorNote message={action.error} />
        {done ? <Note>{done}</Note> : null}
      </div>
    </Section>
  )
}

function NoteBlock({ statement, admin, reload }: { statement: RoyaltyStatement; admin: boolean; reload: () => void }) {
  const action = useAction()
  const [text, setText] = useState(statement.note ?? '')
  const [saved, setSaved] = useState(false)
  if (!admin) {
    return statement.note ? (
      <Section title="Note">
        <p className="whitespace-pre-wrap">{statement.note}</p>
      </Section>
    ) : null
  }
  if (statement.status === 'void') return null
  async function save(event: FormEvent) {
    event.preventDefault()
    setSaved(false)
    const done = await action.run(async () => ok(await db().from('royalty_statements').update({ note: text.trim() || null }).eq('id', statement.id)))
    if (done) {
      setSaved(true)
      reload()
    }
  }
  return (
    <Section title="Note on the statement">
      <form onSubmit={save} className="grid gap-3 print:hidden">
        <textarea className="input min-h-20" value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} />
        <ErrorNote message={action.error} />
        {saved ? <Note>Saved.</Note> : null}
        <div>
          <Button type="submit" variant="quiet" busy={action.busy}>
            Save the note
          </Button>
        </div>
      </form>
      {statement.note ? <p className="hidden whitespace-pre-wrap print:block">{statement.note}</p> : null}
    </Section>
  )
}

// -----------------------------------------------------------------------------
// Ledger
// -----------------------------------------------------------------------------
function LedgerSection({ data, reload, admin }: { data: MoneyData; reload: () => void; admin: boolean }) {
  const { artistById, org } = useWorkspace()
  const [adding, setAdding] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const gone = useMemo(() => reversedIds(data.ledger), [data.ledger])
  const list = showAll ? data.ledger : data.ledger.slice(0, 25)

  return (
    <Section
      title="Ledger"
      aside={
        admin && !adding ? (
          <Button variant="ghost" onClick={() => setAdding(true)}>
            Add an entry
          </Button>
        ) : null
      }
    >
      {adding ? <LedgerForm onDone={(saved) => (setAdding(false), saved && reload())} /> : null}
      {data.ledger.length === 0 ? (
        <p className="text-muted">
          Nothing yet. Add what you spend on each artist (recording, video, ads, advances) and tick “recoup” for what comes back out of their royalties.
        </p>
      ) : (
        <>
          <ul className="rows">
            {list.map((entry) => (
              <LedgerRow
                key={entry.id}
                entry={entry}
                artistName={entry.artist_id ? artistById.get(entry.artist_id)?.name : undefined}
                reversed={gone.has(entry.id)}
                admin={admin}
                base={org.base_currency}
                reload={reload}
              />
            ))}
          </ul>
          {data.ledger.length > list.length ? (
            <Button variant="ghost" className="mt-2" onClick={() => setShowAll(true)}>
              Show all {data.ledger.length}
            </Button>
          ) : null}
        </>
      )}
    </Section>
  )
}

function LedgerRow({
  entry,
  artistName,
  reversed,
  admin,
  base,
  reload,
}: {
  entry: LedgerEntry
  artistName: string | undefined
  reversed: boolean
  admin: boolean
  base: string
  reload: () => void
}) {
  const action = useAction()
  const [reversing, setReversing] = useState(false)
  const [why, setWhy] = useState('')
  const sign = entry.kind === 'income' ? '+' : entry.kind === 'reversal' ? '' : '-'
  async function reverse() {
    const done = await action.run(async () =>
      ok(
        await db()
          .from('ledger_entries')
          .insert({ org_id: entry.org_id, kind: 'reversal', description: why.trim() || `Reverses: ${entry.description}`.slice(0, 300), reverses: entry.id }),
      ),
    )
    if (done) {
      setReversing(false)
      reload()
    }
  }
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span className="w-20 text-sm text-muted">{formatDay(entry.occurred_on)}</span>
        <span className="min-w-0 flex-1">
          <span className={`block font-medium ${reversed ? 'line-through text-faint' : ''}`}>{entry.description}</span>
          <span className="block text-sm text-muted">
            {KIND_LABELS[entry.kind]}
            {entry.kind !== 'reversal' ? `, ${CATEGORY_LABELS[entry.category]}` : ''}
            {artistName ? `, ${artistName}` : ''}
            {entry.recoupable ? ', recoupable' : ''}
            {entry.reference ? `, ref ${entry.reference}` : ''}
            {reversed ? ', reversed' : ''}
          </span>
        </span>
        <span className={`text-right tabular-nums ${reversed ? 'line-through text-faint' : ''}`}>
          {sign}
          {formatMoney(entry.amount_minor, entry.currency)}
          {entry.currency !== base ? <span className="block text-xs text-muted">{formatMoney(entry.base_minor, base)}</span> : null}
        </span>
        {admin && !reversed && entry.kind !== 'reversal' && !reversing ? (
          <Button variant="ghost" onClick={() => setReversing(true)}>
            Reverse
          </Button>
        ) : null}
      </div>
      {reversing ? (
        <div className="mt-2 grid gap-2 rounded-xl bg-sunken p-3">
          <Field label="Why?" hint="Entries are never edited or deleted. A reversal cancels this one and both stay in the books.">
            <input className="input" value={why} onChange={(e) => setWhy(e.target.value)} maxLength={300} />
          </Field>
          <div className="flex gap-2">
            <Button variant="danger" busy={action.busy} onClick={() => void reverse()}>
              Reverse it
            </Button>
            <Button variant="ghost" onClick={() => setReversing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
      <ErrorNote message={action.error} />
    </li>
  )
}

const ENTRY_KINDS = ['expense', 'advance', 'income'] as const
const CATEGORIES = Object.keys(CATEGORY_LABELS) as LedgerCategory[]

function LedgerForm({ onDone }: { onDone: (saved: boolean) => void }) {
  const { org, artists } = useWorkspace()
  const action = useAction()
  const [kind, setKind] = useState<(typeof ENTRY_KINDS)[number]>('expense')
  const [artistId, setArtistId] = useState('')
  const [category, setCategory] = useState<LedgerCategory>('recording')
  const [description, setDescription] = useState('')
  const [on, setOn] = useState(today())
  const [currency, setCurrency] = useState(org.base_currency)
  const [amount, setAmount] = useState('')
  const [rate, setRate] = useState('')
  const [rateOn, setRateOn] = useState(today())
  const [source, setSource] = useState('')
  const [recoup, setRecoup] = useState(true)
  const [reference, setReference] = useState('')
  const foreign = currency !== org.base_currency
  const canRecoup = kind !== 'income' && Boolean(artistId)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const cents = parseMoney(amount)
    if (!description.trim()) return action.setError('Say what it was for.')
    if (!cents) return action.setError('Enter the amount.')
    const fx = foreign ? parseRate(rate) : null
    if (foreign && (!fx || !rateOn || !source.trim())) {
      return action.setError(`An amount in ${currency} needs the rate to ${org.base_currency}, the date of that rate and where it came from.`)
    }
    const saved = await action.run(async () =>
      ok(
        await db()
          .from('ledger_entries')
          .insert({
            org_id: org.id,
            artist_id: artistId || null,
            kind,
            category: kind === 'advance' ? 'advance' : category,
            description: description.trim(),
            occurred_on: on,
            currency,
            amount_minor: cents,
            fx_rate: fx,
            fx_date: foreign ? rateOn : null,
            fx_source: foreign ? source.trim() : null,
            recoupable: canRecoup && recoup,
            reference: reference.trim() || null,
          }),
      ),
    )
    if (saved) onDone(true)
  }

  return (
    <form onSubmit={submit} className="mb-4 grid gap-4 rounded-xl bg-sunken p-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="What kind">
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value as (typeof ENTRY_KINDS)[number])}>
            {ENTRY_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Artist" hint={kind === 'income' ? undefined : 'Needed to recoup it.'}>
          <select className="input" value={artistId} onChange={(e) => setArtistId(e.target.value)}>
            <option value="">The label itself</option>
            {artists.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
        {kind !== 'advance' ? (
          <Field label="Category">
            <select className="input" value={category} onChange={(e) => setCategory(e.target.value as LedgerCategory)}>
              {CATEGORIES.filter((c) => c !== 'advance').map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
      </div>
      <Field label="What it was for">
        <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} required />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Date">
          <input className="input" type="date" value={on} onChange={(e) => setOn(e.target.value)} required />
        </Field>
        <Field label="Currency">
          <select className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {[...new Set([org.base_currency, ...CURRENCIES])].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Amount">
          <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </Field>
      </div>
      {foreign ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={`1 ${currency} in ${org.base_currency}`}>
            <input className="input" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
          </Field>
          <Field label="Rate on">
            <input className="input" type="date" value={rateOn} onChange={(e) => setRateOn(e.target.value)} />
          </Field>
          <Field label="Where the rate came from">
            <input className="input" value={source} onChange={(e) => setSource(e.target.value)} maxLength={120} />
          </Field>
        </div>
      ) : null}
      {canRecoup ? (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="check mt-0.5" checked={recoup} onChange={(e) => setRecoup(e.target.checked)} />
          <span>
            Recoup it from the artist’s royalties
            <span className="block text-muted">Statements take it back before the artist is paid, as your deal says.</span>
          </span>
        </label>
      ) : null}
      <Field label="Reference" hint="Receipt or invoice number, optional.">
        <input className="input" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} />
      </Field>
      <p className="text-sm text-muted">Entries can’t be edited or deleted once saved. A mistake is fixed by reversing it.</p>
      <ErrorNote message={action.error} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" busy={action.busy}>
          Save the entry
        </Button>
        <Button variant="ghost" onClick={() => onDone(false)}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

// -----------------------------------------------------------------------------
// Deals
// -----------------------------------------------------------------------------
function DealsSection({ data, reload, admin }: { data: MoneyData; reload: () => void; admin: boolean }) {
  const { artists } = useWorkspace()
  const signed = artists.filter((a) => !a.is_label_brand)
  if (!signed.length) return null
  return (
    <Section title="Deals">
      <p className="mb-2 text-sm text-muted">Each artist’s share of what the label receives, and how often they get a statement.</p>
      <ul className="rows">
        {signed.map((artist) => (
          <DealRow key={artist.id} artist={artist} deal={data.deals.find((d) => d.artist_id === artist.id)} admin={admin} reload={reload} />
        ))}
      </ul>
    </Section>
  )
}

function DealRow({
  artist,
  deal,
  admin,
  reload,
}: {
  artist: { id: string; name: string; org_id: string }
  deal: ArtistDeal | undefined
  admin: boolean
  reload: () => void
}) {
  const action = useAction()
  const [editing, setEditing] = useState(false)
  const [percent, setPercent] = useState(deal ? String(deal.royalty_percent) : '')
  const [frequency, setFrequency] = useState<DealFrequency>(deal?.frequency ?? 'quarterly')

  async function save(event: FormEvent) {
    event.preventDefault()
    const share = parsePercent(percent)
    if (share === null) return action.setError('The share is a percentage from 0 to 100.')
    const saved = await action.run(async () => {
      if (deal) ok(await db().from('artist_deals').update({ royalty_percent: share, frequency }).eq('id', deal.id))
      else ok(await db().from('artist_deals').insert({ org_id: artist.org_id, artist_id: artist.id, royalty_percent: share, frequency }))
    })
    if (saved) {
      setEditing(false)
      reload()
    }
  }

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <ArtistChip artist={artist} className="flex-1 text-ink" />
        <span className="text-sm tabular-nums text-muted">
          {deal ? `${deal.royalty_percent}%, ${FREQUENCY_LABELS[deal.frequency].toLowerCase()}` : 'No deal set'}
        </span>
        {admin && !editing ? (
          <Button variant="ghost" onClick={() => setEditing(true)}>
            {deal ? 'Change' : 'Set the deal'}
          </Button>
        ) : null}
      </div>
      {editing ? (
        <form onSubmit={save} className="mt-2 grid gap-3 rounded-xl bg-sunken p-3 sm:grid-cols-[8rem_1fr_auto] sm:items-end">
          <Field label="Artist share (%)">
            <input className="input" inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} />
          </Field>
          <Field label="Statements">
            <select className="input" value={frequency} onChange={(e) => setFrequency(e.target.value as DealFrequency)}>
              {(Object.keys(FREQUENCY_LABELS) as DealFrequency[]).map((f) => (
                <option key={f} value={f}>
                  {FREQUENCY_LABELS[f]}
                </option>
              ))}
            </select>
          </Field>
          <div className="flex gap-2">
            <Button type="submit" variant="primary" busy={action.busy}>
              Save
            </Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      <ErrorNote message={action.error} />
    </li>
  )
}

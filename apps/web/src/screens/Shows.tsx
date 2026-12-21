// Phase 7, bookings and touring: every show from inquiry to settled.
import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Printer } from 'lucide-react'
import { ArtistChip, BackLink, Button, Dot, Empty, ErrorNote, Field, Loading, PageHeader, SectionTitle } from '../components/ui'
import {
  COST_COLUMNS,
  COST_LABELS,
  NEXT_ACTION,
  PAID_BY_LABELS,
  PAYMENT_KIND_LABELS,
  SHOW_COLUMNS,
  SHOW_METHOD_LABELS,
  SHOW_MONEY_COLUMNS,
  SHOW_PAYMENT_COLUMNS,
  STAGES,
  STAGE_LABELS,
  TRAVELLER_COLUMNS,
  TRAVELLER_ROLE_LABELS,
  placeLine,
  showWarnings,
  sortShows,
  type CostCategory,
  type CostPaidBy,
  type Show,
  type ShowCost,
  type ShowMoney,
  type ShowPayment,
  type ShowPaymentKind,
  type ShowPaymentMethod,
  type Traveller,
  type TravellerRole,
} from '../lib/bookings'
import { useAction, useLoad } from '../lib/hooks'
import { CURRENCIES, formatMoney, moneyInput, parseMoney } from '../lib/money'
import { canSeeMoney, managesArtist } from '../lib/roles'
import { formatDay } from '../lib/studio'
import { db, ok, rows } from '../lib/supabase'
import { dayKey, deviceTimeZone } from '../lib/time'
import { useWorkspace } from '../workspace'
import { QuickLinks } from '../components/QuickLinks'

interface ShowsData {
  shows: Show[]
  money: ShowMoney[]
  payments: ShowPayment[]
  travellers: Traveller[]
  costs: ShowCost[]
}

function today(): string {
  return dayKey(new Date(), deviceTimeZone())
}

function useShows() {
  const { org } = useWorkspace()
  return useLoad<ShowsData>(async () => {
    const client = db()
    const [shows, money, payments, travellers, costs] = await Promise.all([
      client.from('shows').select(SHOW_COLUMNS).eq('org_id', org.id).order('show_date'),
      client.from('show_money').select(SHOW_MONEY_COLUMNS),
      client.from('show_payments').select(SHOW_PAYMENT_COLUMNS).eq('org_id', org.id).order('paid_on'),
      client.from('show_travellers').select(TRAVELLER_COLUMNS).eq('org_id', org.id).order('created_at'),
      client.from('show_costs').select(COST_COLUMNS).eq('org_id', org.id).order('created_at'),
    ])
    return {
      shows: rows<Show>(shows),
      money: rows<ShowMoney>(money),
      payments: rows<ShowPayment>(payments),
      travellers: rows<Traveller>(travellers),
      costs: rows<ShowCost>(costs),
    }
  }, org.id)
}

export function ShowsScreen({ params }: { params: string[] }) {
  const { me } = useWorkspace()
  const data = useShows()
  if (!canSeeMoney(me.role)) return <Empty title="Shows are for the label’s admins, managers and artists" />
  if (!data.data) return data.error ? <ErrorNote message={data.error} /> : <Loading label="Loading shows" />
  if (params[0] === 'new') return <NewShow onDone={(id) => (data.reload(), (window.location.hash = id ? `/shows/${id}` : '/shows'))} />
  if (params[0]) return <ShowPage showId={params[0]} data={data.data} reload={data.reload} loading={data.loading} />
  return <ShowList data={data.data} />
}

// -----------------------------------------------------------------------------
// The list
// -----------------------------------------------------------------------------
function ShowList({ data }: { data: ShowsData }) {
  const { me, myLinks, artists, artistById } = useWorkspace()
  const now = today()
  const { upcoming, past } = useMemo(() => sortShows(data.shows, now), [data.shows, now])
  const canAdd = artists.some((a) => managesArtist(me.role, a.id, myLinks))
  const moneyOf = new Map(data.money.map((m) => [m.show_id, m]))

  const row = (show: Show) => {
    const artist = artistById.get(show.artist_id)
    const warnings = showWarnings(show, moneyOf.get(show.id), data.travellers.filter((t) => t.show_id === show.id), now, artist?.home_country ?? null)
    return (
      <li key={show.id}>
        <a href={`#/shows/${show.id}`} className="flex items-center gap-4 py-3 hover:bg-hover">
          <span className="w-14 text-center">
            <span className="block text-xs uppercase text-muted">{formatDay(show.show_date).split(' ')[1]}</span>
            <span className="block text-xl font-semibold tabular-nums">{formatDay(show.show_date).split(' ')[0]}</span>
          </span>
          <span className="min-w-0 flex-1">
            <span className={`block truncate font-medium ${show.stage === 'cancelled' ? 'line-through text-faint' : ''}`}>{show.title}</span>
            <span className="flex flex-wrap items-center gap-x-3 text-sm text-muted">
              {artist ? <ArtistChip artist={artist} /> : null}
              <span className="truncate">{placeLine(show)}</span>
            </span>
          </span>
          <span className="flex items-center gap-2 text-sm text-muted">
            {warnings[0] ? <Dot tone={warnings[0].tone} /> : show.stage === 'settled' ? <Dot tone="green" /> : null}
            {STAGE_LABELS[show.stage]}
          </span>
        </a>
      </li>
    )
  }

  return (
    <div>
      <PageHeader title="Shows" />
      <QuickLinks label="Show tools" links={[{ href: '#/tools/calc/show', text: 'Show budget' }, { href: '#/tools/doc/booking', text: 'Booking agreement' }, { href: '#/tools/doc/onesheet', text: 'Artist one-sheet' }]} />
      {canAdd ? (
        <a className="btn btn-primary" href="#/shows/new">
          New show
        </a>
      ) : null}
      {data.shows.length === 0 ? (
        <div className="mt-6">
          <Empty title="No shows yet" />
        </div>
      ) : null}
      {upcoming.length ? (
        <section className="mt-8">
          <SectionTitle title="Coming up" count={upcoming.length} />
          <ul className="rows">{upcoming.map(row)}</ul>
        </section>
      ) : null}
      {past.length ? (
        <section className="mt-8">
          <SectionTitle title="Past and cancelled" count={past.length} />
          <ul className="rows">{past.map(row)}</ul>
        </section>
      ) : null}
    </div>
  )
}

function NewShow({ onDone }: { onDone: (id: string | null) => void }) {
  const { org, me, myLinks, artists } = useWorkspace()
  const mine = artists.filter((a) => managesArtist(me.role, a.id, myLinks))
  const action = useAction()
  const [artistId, setArtistId] = useState(mine[0]?.id ?? '')
  const [title, setTitle] = useState('')
  const [date, setDate] = useState('')
  const [venue, setVenue] = useState('')
  const [city, setCity] = useState('')
  const [country, setCountry] = useState('')
  const [promoter, setPromoter] = useState('')
  const [contact, setContact] = useState('')
  const [currency, setCurrency] = useState(org.base_currency)
  const [fee, setFee] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!artistId || !title.trim() || !date) return action.setError('Artist, title and date are needed.')
    if (country && !/^[A-Za-z]{2}$/.test(country.trim())) return action.setError('Country is a two-letter code, like GB or US.')
    const cents = fee.trim() ? parseMoney(fee) : 0
    if (cents === null) return action.setError('Check the fee.')
    let id = ''
    const saved = await action.run(async () => {
      const result = await db()
        .from('shows')
        .insert({
          org_id: org.id,
          artist_id: artistId,
          title: title.trim(),
          show_date: date,
          venue: venue.trim() || null,
          city: city.trim() || null,
          country: country.trim().toUpperCase() || null,
          promoter_name: promoter.trim() || null,
          promoter_contact: contact.trim() || null,
          currency,
          fee_cents: cents,
        })
        .select('id')
        .single()
      if (result.error) throw result.error
      id = (result.data as { id: string }).id
    })
    if (saved) onDone(id)
  }

  return (
    <div>
      <BackLink href="#/shows">Shows</BackLink>
      <PageHeader title="New show" />
      <form onSubmit={submit} className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Artist">
            <select className="input" value={artistId} onChange={(e) => setArtistId(e.target.value)}>
              {mine.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Date">
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </Field>
        </div>
        <Field label="Title">
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder="Reggae Sumfest, Night 2" required />
        </Field>
        <div className="grid gap-4 sm:grid-cols-[1fr_1fr_6rem]">
          <Field label="Venue">
            <input className="input" value={venue} onChange={(e) => setVenue(e.target.value)} maxLength={160} />
          </Field>
          <Field label="City">
            <input className="input" value={city} onChange={(e) => setCity(e.target.value)} maxLength={120} />
          </Field>
          <Field label="Country">
            <input className="input uppercase" value={country} onChange={(e) => setCountry(e.target.value)} maxLength={2} placeholder="GB" />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Promoter">
            <input className="input" value={promoter} onChange={(e) => setPromoter(e.target.value)} maxLength={120} />
          </Field>
          <Field label="Promoter email or phone">
            <input className="input" value={contact} onChange={(e) => setContact(e.target.value)} maxLength={200} />
          </Field>
        </div>
        <div className="grid grid-cols-[7rem_1fr] gap-4">
          <Field label="Currency">
            <CurrencySelect value={currency} onChange={setCurrency} />
          </Field>
          <Field label="Fee">
            <input className="input" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="Leave empty if not agreed" />
          </Field>
        </div>
        <ErrorNote message={action.error} />
        <div className="flex gap-2">
          <Button type="submit" variant="primary" busy={action.busy}>
            Save
          </Button>
          <Button variant="ghost" onClick={() => onDone(null)}>
            Cancel
          </Button>
        </div>
      </form>
    </div>
  )
}

function CurrencySelect({ value: current, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <select className="input" value={current} onChange={(e) => onChange(e.target.value)}>
      {[...new Set([current, ...CURRENCIES])].map((c) => (
        <option key={c} value={c}>
          {c}
        </option>
      ))}
    </select>
  )
}

// -----------------------------------------------------------------------------
// One show
// -----------------------------------------------------------------------------
function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-10">
      <SectionTitle title={title} action={aside} />
      <div className="mt-2">{children}</div>
    </section>
  )
}

function Amount({ label, value: amount, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-6 ${strong ? 'font-semibold' : ''}`}>
      <dt className={strong ? '' : 'text-muted'}>{label}</dt>
      <dd className="tabular-nums">{amount}</dd>
    </div>
  )
}

interface ShowProps {
  show: Show
  money: ShowMoney | undefined
  payments: ShowPayment[]
  travellers: Traveller[]
  costs: ShowCost[]
  runs: boolean
  reload: () => void
}

function ShowPage({ showId, data, reload, loading }: { showId: string; data: ShowsData; reload: () => void; loading: boolean }) {
  const { me, myLinks, artistById } = useWorkspace()
  const show = data.shows.find((s) => s.id === showId)
  if (!show) {
    if (loading) return <Loading label="Opening the show" />
    return (
      <div>
        <BackLink href="#/shows">Shows</BackLink>
        <Empty title="This show isn’t here" />
      </div>
    )
  }
  const props: ShowProps = {
    show,
    money: data.money.find((m) => m.show_id === show.id),
    payments: data.payments.filter((p) => p.show_id === show.id),
    travellers: data.travellers.filter((t) => t.show_id === show.id),
    costs: data.costs.filter((c) => c.show_id === show.id),
    runs: managesArtist(me.role, show.artist_id, myLinks),
    reload,
  }
  const artist = artistById.get(show.artist_id)
  const warnings = showWarnings(show, props.money, props.travellers, today(), artist?.home_country ?? null)

  return (
    <div>
      <div className="print:hidden">
        <BackLink href="#/shows">Shows</BackLink>
      </div>
      <PageHeader title={show.title}>
        <span className="flex flex-wrap items-center gap-x-3">
          {artist ? <ArtistChip artist={artist} /> : null}
          <span>{formatDay(show.show_date, true)}</span>
          <span>{placeLine(show)}</span>
        </span>
      </PageHeader>

      <StageBar {...props} />

      {warnings.length ? (
        <ul className="mt-4 grid gap-1 print:hidden">
          {warnings.map((w) => (
            <li key={w.text} className="flex items-center gap-2 text-sm">
              <Dot tone={w.tone} />
              {w.text}
            </li>
          ))}
        </ul>
      ) : null}

      <MoneyBlock {...props} />
      <PartyBlock {...props} />
      <AdvanceBlock {...props} />
      <CostsBlock {...props} />
      <DetailsBlock {...props} />
    </div>
  )
}

function StageBar({ show, runs, reload }: ShowProps) {
  const action = useAction()
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')
  const at = STAGES.indexOf(show.stage as (typeof STAGES)[number])
  const next = STAGES[at + 1]

  async function move(stage: string, why?: string) {
    const done = await action.run(async () => {
      const result = await db().rpc('move_show', { p_show: show.id, p_stage: stage, p_reason: why ?? null })
      if (result.error) throw result.error
    })
    if (done) {
      setCancelling(false)
      reload()
    }
  }

  return (
    <div className="print:hidden">
      <ol className="flex flex-wrap gap-1 text-xs font-medium">
        {show.stage === 'cancelled' ? (
          <li className="rounded-full bg-sunken px-2.5 py-1 text-danger">Cancelled: {show.cancel_reason}</li>
        ) : (
          STAGES.map((stage, i) => (
            <li key={stage} className={`rounded-full px-2.5 py-1 ${i <= at ? 'bg-primary text-on-primary' : 'bg-sunken text-muted'}`}>
              {STAGE_LABELS[stage]}
            </li>
          ))
        )}
      </ol>
      {runs && show.stage !== 'cancelled' && show.stage !== 'settled' ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {next && NEXT_ACTION[show.stage] ? (
            <Button variant="primary" busy={action.busy} onClick={() => void move(next)}>
              {NEXT_ACTION[show.stage]}
            </Button>
          ) : null}
          {at > 0 ? (
            <Button variant="ghost" busy={action.busy} onClick={() => void move(STAGES[at - 1]!)}>
              Back a step
            </Button>
          ) : null}
          {!cancelling ? (
            <Button variant="ghost" onClick={() => setCancelling(true)}>
              Cancel show
            </Button>
          ) : null}
        </div>
      ) : null}
      {cancelling ? (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Field label="Reason" className="min-w-64 flex-1">
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </Field>
          <Button variant="danger" busy={action.busy} onClick={() => void move('cancelled', reason)}>
            Cancel show
          </Button>
          <Button variant="ghost" onClick={() => setCancelling(false)}>
            Keep
          </Button>
        </div>
      ) : null}
      <div className="mt-2">
        <ErrorNote message={action.error} />
      </div>
    </div>
  )
}

const PAYMENT_KINDS: ShowPaymentKind[] = ['deposit', 'balance', 'bonus', 'refund']
const METHODS = Object.keys(SHOW_METHOD_LABELS) as ShowPaymentMethod[]

function MoneyBlock({ show, money, payments, runs, reload }: ShowProps) {
  const action = useAction()
  const [adding, setAdding] = useState(false)
  const [kind, setKind] = useState<ShowPaymentKind>('deposit')
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<ShowPaymentMethod>('bank_transfer')
  const [reference, setReference] = useState('')
  const [paidOn, setPaidOn] = useState(today())
  const c = show.currency
  const frozen = show.stage === 'settled'

  function open() {
    const firstDeposit = money && money.paid_cents < money.deposit_cents
    setKind(firstDeposit ? 'deposit' : 'balance')
    setAmount(moneyInput(money ? (firstDeposit ? money.deposit_cents - money.paid_cents : Math.max(money.balance_cents, 0)) : 0))
    setAdding(true)
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    const cents = parseMoney(amount)
    if (!cents) return action.setError('Enter the amount.')
    const done = await action.run(async () =>
      ok(await db().from('show_payments').insert({ org_id: show.org_id, show_id: show.id, kind, amount_cents: cents, method, reference: reference.trim() || null, paid_on: paidOn })),
    )
    if (done) {
      setAdding(false)
      setReference('')
      reload()
    }
  }

  async function remove(id: string) {
    const done = await action.run(async () => ok(await db().from('show_payments').delete().eq('id', id)))
    if (done) reload()
  }

  return (
    <Section
      title="Money"
      aside={
        runs && !frozen && !adding && show.fee_cents > 0 ? (
          <Button variant="ghost" onClick={open}>
            Record payment
          </Button>
        ) : null
      }
    >
      {money && show.fee_cents > 0 ? (
        <dl className="grid max-w-sm gap-1.5 text-[0.9375rem]">
          <Amount label="Fee" value={formatMoney(show.fee_cents, c)} />
          {show.bonus_cents ? <Amount label="Bonus" value={formatMoney(show.bonus_cents, c)} /> : null}
          <Amount label={`Deposit (${show.deposit_percent}%)`} value={formatMoney(money.deposit_cents, c)} />
          <Amount label="Received" value={formatMoney(money.paid_cents, c)} />
          <Amount label="Balance" value={formatMoney(Math.max(money.balance_cents, 0), c)} strong />
          <div className="my-1 border-t border-line" />
          {money.commission_cents ? <Amount label={`Commission (${show.commission_percent}%)`} value={`-${formatMoney(money.commission_cents, c)}`} /> : null}
          {money.costs_cents ? <Amount label="Costs" value={`-${formatMoney(money.costs_cents, c)}`} /> : null}
          {money.per_diems_cents ? <Amount label="Per diems" value={`-${formatMoney(money.per_diems_cents, c)}`} /> : null}
          <Amount label="Net" value={`${money.net_cents < 0 ? '-' : ''}${formatMoney(Math.abs(money.net_cents), c)}`} strong />
        </dl>
      ) : (
        <p className="text-muted">No fee yet.</p>
      )}

      {adding ? (
        <form onSubmit={save} className="mt-4 grid gap-3 rounded-xl bg-sunken p-4 sm:grid-cols-2">
          <Field label="Type">
            <select className="input" value={kind} onChange={(e) => setKind(e.target.value as ShowPaymentKind)}>
              {PAYMENT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {PAYMENT_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </Field>
          <Field label={`Amount (${c})`}>
            <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="Method">
            <select className="input" value={method} onChange={(e) => setMethod(e.target.value as ShowPaymentMethod)}>
              {METHODS.map((m) => (
                <option key={m} value={m}>
                  {SHOW_METHOD_LABELS[m]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Date">
            <input className="input" type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
          </Field>
          <Field label="Reference" className="sm:col-span-2">
            <input className="input" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} />
          </Field>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" variant="primary" busy={action.busy}>
              Save
            </Button>
            <Button variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {payments.length ? (
        <ul className="rows mt-4">
          {payments.map((p) => (
            <li key={p.id} className="flex items-center gap-4 py-2">
              <span className="w-20 text-sm text-muted">{formatDay(p.paid_on)}</span>
              <span className="min-w-0 flex-1">
                {PAYMENT_KIND_LABELS[p.kind]} · {SHOW_METHOD_LABELS[p.method]}
                {p.reference ? <span className="text-sm text-muted"> · {p.reference}</span> : null}
              </span>
              <span className={`tabular-nums ${p.kind === 'refund' ? 'text-danger' : ''}`}>
                {p.kind === 'refund' ? '-' : ''}
                {formatMoney(p.amount_cents, c)}
              </span>
              {runs && !frozen ? (
                <Button variant="ghost" busy={action.busy} onClick={() => void remove(p.id)} aria-label="Remove payment">
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      <ErrorNote message={action.error} />
    </Section>
  )
}

const ROLES = Object.keys(TRAVELLER_ROLE_LABELS) as TravellerRole[]

function PartyBlock({ show, travellers, runs, reload }: ShowProps) {
  const action = useAction()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [role, setRole] = useState<TravellerRole>('artist')
  const [passportCountry, setPassportCountry] = useState('')
  const [expires, setExpires] = useState('')
  const [perDiem, setPerDiem] = useState(true)

  async function add(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return action.setError('Add a name.')
    if (passportCountry && !/^[A-Za-z]{2}$/.test(passportCountry.trim())) return action.setError('Passport country is a two-letter code.')
    const done = await action.run(async () =>
      ok(
        await db().from('show_travellers').insert({
          org_id: show.org_id,
          show_id: show.id,
          name: name.trim(),
          role,
          passport_country: passportCountry.trim().toUpperCase() || null,
          passport_expires_on: expires || null,
          per_diem: perDiem,
        }),
      ),
    )
    if (done) {
      setName('')
      setPassportCountry('')
      setExpires('')
      setAdding(false)
      reload()
    }
  }

  async function remove(id: string) {
    const done = await action.run(async () => ok(await db().from('show_travellers').delete().eq('id', id)))
    if (done) reload()
  }

  return (
    <Section
      title="Touring party"
      aside={
        runs && !adding ? (
          <Button variant="ghost" onClick={() => setAdding(true)}>
            Add person
          </Button>
        ) : null
      }
    >
      <PerDiems show={show} runs={runs} reload={reload} />
      {adding ? (
        <form onSubmit={add} className="mt-3 grid gap-3 rounded-xl bg-sunken p-4 sm:grid-cols-2">
          <Field label="Name">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
          </Field>
          <Field label="Role">
            <select className="input" value={role} onChange={(e) => setRole(e.target.value as TravellerRole)}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {TRAVELLER_ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Passport country">
            <input className="input uppercase" value={passportCountry} onChange={(e) => setPassportCountry(e.target.value)} maxLength={2} placeholder="JM" />
          </Field>
          <Field label="Passport expires" hint="Only the date is kept, never the number.">
            <input className="input" type="date" value={expires} onChange={(e) => setExpires(e.target.value)} />
          </Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" className="check" checked={perDiem} onChange={(e) => setPerDiem(e.target.checked)} />
            Gets per diems
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" variant="primary" busy={action.busy}>
              Add
            </Button>
            <Button variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      {travellers.length ? (
        <ul className="rows mt-2">
          {travellers.map((t) => (
            <li key={t.id} className="flex items-center gap-4 py-2">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{t.name}</span>
                <span className="text-sm text-muted"> · {TRAVELLER_ROLE_LABELS[t.role]}</span>
              </span>
              <span className="text-sm text-muted tabular-nums">
                {t.passport_expires_on ? `${t.passport_country ?? ''} ${formatDay(t.passport_expires_on, true)}`.trim() : 'No passport date'}
              </span>
              {runs ? (
                <Button variant="ghost" busy={action.busy} onClick={() => void remove(t.id)}>
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : !adding ? (
        <p className="mt-2 text-muted">Nobody added.</p>
      ) : null}
      <ErrorNote message={action.error} />
    </Section>
  )
}

function PerDiems({ show, runs, reload }: { show: Show; runs: boolean; reload: () => void }) {
  const action = useAction()
  const [editing, setEditing] = useState(false)
  const [amount, setAmount] = useState(moneyInput(show.per_diem_cents))
  const [days, setDays] = useState(String(show.per_diem_days))
  async function save(event: FormEvent) {
    event.preventDefault()
    const cents = amount.trim() ? parseMoney(amount) : 0
    const n = Number(days)
    if (cents === null || !Number.isInteger(n) || n < 0 || n > 365) return action.setError('Check the per diem and days.')
    const done = await action.run(async () => ok(await db().from('shows').update({ per_diem_cents: cents, per_diem_days: n }).eq('id', show.id)))
    if (done) {
      setEditing(false)
      reload()
    }
  }
  if (editing) {
    return (
      <form onSubmit={save} className="flex flex-wrap items-end gap-2">
        <Field label={`Per diem (${show.currency})`} className="w-36">
          <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Days" className="w-20">
          <input className="input" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />
        </Field>
        <Button type="submit" variant="primary" busy={action.busy}>
          Save
        </Button>
        <Button variant="ghost" onClick={() => setEditing(false)}>
          Cancel
        </Button>
        <ErrorNote message={action.error} />
      </form>
    )
  }
  return (
    <p className="text-sm text-muted">
      {show.per_diem_cents ? `${formatMoney(show.per_diem_cents, show.currency)} a day for ${show.per_diem_days} day${show.per_diem_days === 1 ? '' : 's'}` : 'No per diems'}
      {runs && show.stage !== 'settled' ? (
        <>
          {' · '}
          <button type="button" className="font-medium text-ink underline underline-offset-2" onClick={() => setEditing(true)}>
            Change
          </button>
        </>
      ) : null}
    </p>
  )
}

const ADVANCE_FIELDS: { key: keyof Show; label: string; long?: boolean }[] = [
  { key: 'day_contact', label: 'Contact on the day' },
  { key: 'set_time', label: 'Set time' },
  { key: 'load_in', label: 'Load-in' },
  { key: 'soundcheck', label: 'Soundcheck' },
  { key: 'hotel', label: 'Hotel', long: true },
  { key: 'ground_transport', label: 'Ground transport', long: true },
  { key: 'hospitality', label: 'Hospitality and rider', long: true },
  { key: 'tech_notes', label: 'Tech', long: true },
]

function AdvanceBlock({ show, travellers, runs, reload }: ShowProps) {
  const action = useAction()
  const [editing, setEditing] = useState(false)
  const [values, setValues] = useState<Record<string, string>>({})
  const [length, setLength] = useState('')

  function open() {
    setValues(Object.fromEntries(ADVANCE_FIELDS.map((f) => [f.key, (show[f.key] as string | null) ?? ''])))
    setLength(show.set_length_minutes ? String(show.set_length_minutes) : '')
    setEditing(true)
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    const minutes = length.trim() ? Number(length) : null
    if (minutes !== null && (!Number.isInteger(minutes) || minutes < 1 || minutes > 600)) return action.setError('Set length is in minutes.')
    const fields: Record<string, string | number | null> = { set_length_minutes: minutes }
    for (const f of ADVANCE_FIELDS) fields[f.key] = values[f.key]?.trim() || null
    const done = await action.run(async () => ok(await db().from('shows').update(fields).eq('id', show.id)))
    if (done) {
      setEditing(false)
      reload()
    }
  }

  const filled = ADVANCE_FIELDS.filter((f) => show[f.key])
  return (
    <Section
      title="Advancing sheet"
      aside={
        <span className="flex gap-1 print:hidden">
          {filled.length ? (
            <button type="button" className="btn btn-ghost" onClick={() => window.print()}>
              <Printer size={16} aria-hidden="true" /> Print
            </button>
          ) : null}
          {runs && !editing ? (
            <Button variant="ghost" onClick={open}>
              Edit
            </Button>
          ) : null}
        </span>
      }
    >
      {editing ? (
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
          {ADVANCE_FIELDS.map((f) => (
            <Field key={f.key} label={f.label} className={f.long ? 'sm:col-span-2' : ''}>
              {f.long ? (
                <textarea className="input min-h-16" value={values[f.key] ?? ''} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />
              ) : (
                <input className="input" value={values[f.key] ?? ''} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />
              )}
            </Field>
          ))}
          <Field label="Set length (minutes)">
            <input className="input" inputMode="numeric" value={length} onChange={(e) => setLength(e.target.value)} />
          </Field>
          <ErrorNote message={action.error} />
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" variant="primary" busy={action.busy}>
              Save
            </Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : filled.length || show.set_length_minutes ? (
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[10rem_1fr]">
          {filled.map((f) => (
            <div key={f.key} className="contents">
              <dt className="text-muted">{f.label}</dt>
              <dd className="whitespace-pre-wrap">{show[f.key] as string}</dd>
            </div>
          ))}
          {show.set_length_minutes ? (
            <div className="contents">
              <dt className="text-muted">Set length</dt>
              <dd>{show.set_length_minutes} min</dd>
            </div>
          ) : null}
          {travellers.length ? (
            <div className="contents">
              <dt className="text-muted">Party</dt>
              <dd>{travellers.map((t) => `${t.name} (${TRAVELLER_ROLE_LABELS[t.role]})`).join(', ')}</dd>
            </div>
          ) : null}
        </dl>
      ) : (
        <p className="text-muted">Empty.</p>
      )}
    </Section>
  )
}

const COST_CATEGORIES = Object.keys(COST_LABELS) as CostCategory[]
const PAYERS = Object.keys(PAID_BY_LABELS) as CostPaidBy[]

function CostsBlock({ show, costs, runs, reload }: ShowProps) {
  const action = useAction()
  const [adding, setAdding] = useState(false)
  const [category, setCategory] = useState<CostCategory>('flights')
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')
  const [paidBy, setPaidBy] = useState<CostPaidBy>('label')
  const frozen = show.stage === 'settled'

  async function add(event: FormEvent) {
    event.preventDefault()
    const cents = parseMoney(amount)
    if (!description.trim() || !cents) return action.setError('Add what it is and the amount.')
    const done = await action.run(async () =>
      ok(await db().from('show_costs').insert({ org_id: show.org_id, show_id: show.id, category, description: description.trim(), amount_cents: cents, paid_by: paidBy })),
    )
    if (done) {
      setDescription('')
      setAmount('')
      setAdding(false)
      reload()
    }
  }
  async function remove(id: string) {
    const done = await action.run(async () => ok(await db().from('show_costs').delete().eq('id', id)))
    if (done) reload()
  }

  return (
    <Section
      title="Costs"
      aside={
        runs && !frozen && !adding ? (
          <Button variant="ghost" onClick={() => setAdding(true)}>
            Add cost
          </Button>
        ) : null
      }
    >
      {adding ? (
        <form onSubmit={add} className="mb-3 grid gap-3 rounded-xl bg-sunken p-4 sm:grid-cols-2">
          <Field label="Type">
            <select className="input" value={category} onChange={(e) => setCategory(e.target.value as CostCategory)}>
              {COST_CATEGORIES.map((k) => (
                <option key={k} value={k}>
                  {COST_LABELS[k]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Paid by">
            <select className="input" value={paidBy} onChange={(e) => setPaidBy(e.target.value as CostPaidBy)}>
              {PAYERS.map((k) => (
                <option key={k} value={k}>
                  {PAID_BY_LABELS[k]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="What">
            <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} />
          </Field>
          <Field label={`Amount (${show.currency})`}>
            <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <ErrorNote message={action.error} />
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" variant="primary" busy={action.busy}>
              Add
            </Button>
            <Button variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      {costs.length ? (
        <ul className="rows">
          {costs.map((cost) => (
            <li key={cost.id} className="flex items-center gap-4 py-2">
              <span className="min-w-0 flex-1">
                {cost.description}
                <span className="text-sm text-muted">
                  {' '}
                  · {COST_LABELS[cost.category]} · {PAID_BY_LABELS[cost.paid_by]}
                </span>
              </span>
              <span className={`tabular-nums ${cost.paid_by === 'promoter' ? 'text-muted' : ''}`}>{formatMoney(cost.amount_cents, show.currency)}</span>
              {runs && !frozen ? (
                <Button variant="ghost" busy={action.busy} onClick={() => void remove(cost.id)}>
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : !adding ? (
        <p className="text-muted">None.</p>
      ) : null}
    </Section>
  )
}

function DetailsBlock({ show, runs, reload }: ShowProps) {
  const action = useAction()
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState(() => detailsForm(show))
  const frozen = show.stage === 'settled'

  async function save(event: FormEvent) {
    event.preventDefault()
    const fee = form.fee.trim() ? parseMoney(form.fee) : 0
    const bonus = form.bonus.trim() ? parseMoney(form.bonus) : 0
    const deposit = Number(form.deposit)
    const commission = Number(form.commission)
    if (fee === null || bonus === null) return action.setError('Check the fee and bonus.')
    if (!Number.isInteger(deposit) || deposit < 0 || deposit > 100) return action.setError('Deposit is 0 to 100%.')
    if (!Number.isFinite(commission) || commission < 0 || commission > 100) return action.setError('Commission is 0 to 100%.')
    if (form.country && !/^[A-Za-z]{2}$/.test(form.country.trim())) return action.setError('Country is a two-letter code.')
    const fields = {
      title: form.title.trim(),
      show_date: form.date,
      venue: form.venue.trim() || null,
      city: form.city.trim() || null,
      country: form.country.trim().toUpperCase() || null,
      promoter_name: form.promoter.trim() || null,
      promoter_contact: form.contact.trim() || null,
      notes: form.notes.trim() || null,
      ...(frozen ? {} : { currency: form.currency, fee_cents: fee, bonus_cents: bonus, deposit_percent: deposit, commission_percent: commission }),
    }
    const done = await action.run(async () => ok(await db().from('shows').update(fields).eq('id', show.id)))
    if (done) {
      setEditing(false)
      reload()
    }
  }

  async function remove() {
    const done = await action.run(async () => ok(await db().from('shows').delete().eq('id', show.id)))
    if (done) {
      window.location.hash = '/shows'
      reload()
    }
  }

  const set = (key: keyof ReturnType<typeof detailsForm>) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value })

  return (
    <Section
      title="Details"
      aside={
        runs && !editing ? (
          <Button variant="ghost" className="print:hidden" onClick={() => (setForm(detailsForm(show)), setEditing(true))}>
            Edit
          </Button>
        ) : null
      }
    >
      {editing ? (
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
          <Field label="Title" className="sm:col-span-2">
            <input className="input" value={form.title} onChange={set('title')} maxLength={160} />
          </Field>
          <Field label="Date">
            <input className="input" type="date" value={form.date} onChange={set('date')} />
          </Field>
          <Field label="Country">
            <input className="input uppercase" value={form.country} onChange={set('country')} maxLength={2} />
          </Field>
          <Field label="Venue">
            <input className="input" value={form.venue} onChange={set('venue')} maxLength={160} />
          </Field>
          <Field label="City">
            <input className="input" value={form.city} onChange={set('city')} maxLength={120} />
          </Field>
          <Field label="Promoter">
            <input className="input" value={form.promoter} onChange={set('promoter')} maxLength={120} />
          </Field>
          <Field label="Promoter email or phone">
            <input className="input" value={form.contact} onChange={set('contact')} maxLength={200} />
          </Field>
          {frozen ? null : (
            <>
              <Field label="Currency">
                <CurrencySelect value={form.currency} onChange={(c) => setForm({ ...form, currency: c })} />
              </Field>
              <Field label="Fee">
                <input className="input" inputMode="decimal" value={form.fee} onChange={set('fee')} />
              </Field>
              <Field label="Bonus or door split">
                <input className="input" inputMode="decimal" value={form.bonus} onChange={set('bonus')} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Deposit %">
                  <input className="input" inputMode="numeric" value={form.deposit} onChange={set('deposit')} />
                </Field>
                <Field label="Commission %">
                  <input className="input" inputMode="decimal" value={form.commission} onChange={set('commission')} />
                </Field>
              </div>
            </>
          )}
          <Field label="Notes" className="sm:col-span-2">
            <textarea className="input min-h-20" value={form.notes} onChange={set('notes')} maxLength={4000} />
          </Field>
          <ErrorNote message={action.error} />
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" variant="primary" busy={action.busy}>
              Save
            </Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            {show.stage === 'inquiry' || show.stage === 'offered' || show.stage === 'cancelled' ? (
              <Button variant="danger" className="ml-auto" busy={action.busy} onClick={() => void remove()}>
                Delete show
              </Button>
            ) : null}
          </div>
        </form>
      ) : (
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[10rem_1fr]">
          {show.promoter_name ? (
            <div className="contents">
              <dt className="text-muted">Promoter</dt>
              <dd>
                {show.promoter_name}
                {show.promoter_contact ? <span className="text-muted"> · {show.promoter_contact}</span> : null}
              </dd>
            </div>
          ) : null}
          {show.notes ? (
            <div className="contents">
              <dt className="text-muted">Notes</dt>
              <dd className="whitespace-pre-wrap">{show.notes}</dd>
            </div>
          ) : null}
          {!show.promoter_name && !show.notes ? <p className="text-muted">Nothing more.</p> : null}
        </dl>
      )}
    </Section>
  )
}

function detailsForm(show: Show) {
  return {
    title: show.title,
    date: show.show_date,
    venue: show.venue ?? '',
    city: show.city ?? '',
    country: show.country ?? '',
    promoter: show.promoter_name ?? '',
    contact: show.promoter_contact ?? '',
    currency: show.currency,
    fee: moneyInput(show.fee_cents || null),
    bonus: moneyInput(show.bonus_cents || null),
    deposit: String(show.deposit_percent),
    commission: String(show.commission_percent),
    notes: show.notes ?? '',
  }
}

// Money maths for musicians, done in the browser. The per-play rates are
// rough starting points that anyone can change; the screen says so.

export interface PlatformRate {
  id: string
  name: string
  /** US dollars per play, a rough average after the platform's cut, before the distributor's. */
  perPlay: number
}

export const STREAM_RATES: readonly PlatformRate[] = [
  { id: 'spotify', name: 'Spotify', perPlay: 0.003 },
  { id: 'apple', name: 'Apple Music', perPlay: 0.006 },
  { id: 'youtube', name: 'YouTube', perPlay: 0.0007 },
  { id: 'amazon', name: 'Amazon Music', perPlay: 0.004 },
  { id: 'deezer', name: 'Deezer', perPlay: 0.003 },
  { id: 'tidal', name: 'Tidal', perPlay: 0.009 },
  { id: 'audiomack', name: 'Audiomack', perPlay: 0.001 },
]

export interface StreamLine {
  id: string
  plays: number
  perPlay: number
}

/** What a set of plays pays: per platform, the total, and after the distributor's cut. */
export function streamEarnings(lines: StreamLine[], distributorCut: number) {
  const cut = clamp(distributorCut, 0, 100) / 100
  const per = lines.map((l) => ({ id: l.id, gross: Math.max(0, l.plays) * Math.max(0, l.perPlay) }))
  const gross = per.reduce((s, l) => s + l.gross, 0)
  return { per, gross, net: gross * (1 - cut), plays: lines.reduce((s, l) => s + Math.max(0, l.plays), 0) }
}

/** Plays needed to earn a target, at the mix of rates given (weighted by plays, or evenly if none). */
export function playsFor(target: number, lines: StreamLine[], distributorCut: number): number | null {
  const total = lines.reduce((s, l) => s + Math.max(0, l.plays), 0)
  const rate = total
    ? lines.reduce((s, l) => s + Math.max(0, l.plays) * Math.max(0, l.perPlay), 0) / total
    : lines.reduce((s, l) => s + Math.max(0, l.perPlay), 0) / (lines.length || 1)
  const net = rate * (1 - clamp(distributorCut, 0, 100) / 100)
  return net > 0 ? Math.ceil(Math.max(0, target) / net) : null
}

export interface Share {
  name: string
  percent: number
}

/** Splits an amount by percent. Rounds to cents and puts any leftover cent on the biggest share. */
export function splitAmount(amount: number, shares: Share[]) {
  const total = shares.reduce((s, x) => s + Math.max(0, x.percent), 0)
  const cents = Math.round(Math.max(0, amount) * 100)
  const parts = shares.map((s) => Math.floor((cents * Math.max(0, s.percent)) / 100))
  const used = parts.reduce((s, p) => s + p, 0)
  const expected = Math.round((cents * Math.min(total, 100)) / 100)
  if (parts.length && total > 0) {
    let biggest = 0
    shares.forEach((s, i) => {
      if (s.percent > shares[biggest]!.percent) biggest = i
    })
    parts[biggest]! += expected - used
  }
  return { parts: parts.map((p) => p / 100), totalPercent: total, balanced: Math.abs(total - 100) < 0.001 }
}

/** How long an advance takes to pay back at a royalty rate. */
export function recoupment(input: { advance: number; costs: number; royaltyPercent: number; incomePerPlay: number; monthlyPlays: number }) {
  const owed = Math.max(0, input.advance) + Math.max(0, input.costs)
  const perPlay = Math.max(0, input.incomePerPlay) * (clamp(input.royaltyPercent, 0, 100) / 100)
  const plays = perPlay > 0 ? Math.ceil(owed / perPlay) : null
  const months = plays !== null && input.monthlyPlays > 0 ? Math.ceil(plays / input.monthlyPlays) : null
  return { owed, perPlay, plays, months }
}

/** What a show leaves after costs and commission. */
export function showBudget(input: {
  fee: number
  people: number
  nights: number
  flights: number
  hotelPerNight: number
  perDiem: number
  band: number
  other: number
  commissionPercent: number
}) {
  const people = Math.max(0, Math.round(input.people))
  const nights = Math.max(0, Math.round(input.nights))
  const travel = Math.max(0, input.flights) * people
  const hotel = Math.max(0, input.hotelPerNight) * nights * Math.ceil(people / 2)
  const food = Math.max(0, input.perDiem) * people * Math.max(1, nights)
  const commission = Math.max(0, input.fee) * (clamp(input.commissionPercent, 0, 100) / 100)
  const costs = travel + hotel + food + Math.max(0, input.band) + Math.max(0, input.other) + commission
  return { travel, hotel, food, commission, costs, left: Math.max(0, input.fee) - costs }
}

export function clamp(n: number, low: number, high: number): number {
  return Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : low
}

export function money(n: number, digits = 2): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n)
}

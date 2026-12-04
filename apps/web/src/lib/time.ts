// Calendar maths in a named time zone, without a date library.
// A "day key" is a YYYY-MM-DD string for a calendar day in some zone.

export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date(0))
    return true
  } catch {
    return false
  }
}

function parts(at: Date, timeZone: string): Record<string, number> {
  const out: Record<string, number> = {}
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  for (const part of formatter.formatToParts(at)) {
    if (part.type !== 'literal') out[part.type] = Number(part.value)
  }
  return out
}

function pad(n: number, width = 2): string {
  return String(n).padStart(width, '0')
}

/** The calendar day (YYYY-MM-DD) that `at` falls on in `timeZone`. */
export function dayKey(at: Date, timeZone: string): string {
  const p = parts(at, timeZone)
  return `${pad(p.year ?? 1970, 4)}-${pad(p.month ?? 1)}-${pad(p.day ?? 1)}`
}

function parseKey(key: string): [number, number, number] {
  const [y, m, d] = key.split('-').map(Number)
  return [y ?? 1970, m ?? 1, d ?? 1]
}

/** Milliseconds the zone is ahead of UTC at instant `at`. */
function offsetMs(at: Date, timeZone: string): number {
  const p = parts(at, timeZone)
  const wallAsUtc = Date.UTC(p.year ?? 1970, (p.month ?? 1) - 1, p.day ?? 1, p.hour ?? 0, p.minute ?? 0, p.second ?? 0)
  return wallAsUtc - Math.floor(at.getTime() / 1000) * 1000
}

/** The instant when the clock on the wall in `timeZone` shows the given time. */
export function zonedTimeToUtc(
  key: string,
  hour: number,
  minute: number,
  second: number,
  ms: number,
  timeZone: string,
): Date {
  const [y, m, d] = parseKey(key)
  const guess = Date.UTC(y, m - 1, d, hour, minute, second, ms)
  const first = offsetMs(new Date(guess), timeZone)
  let result = guess - first
  const second_ = offsetMs(new Date(result), timeZone)
  if (second_ !== first) result = guess - second_
  return new Date(result)
}

/** Last millisecond of a calendar day in `timeZone`, as ISO. Used for date-only due dates. */
export function endOfDayISO(key: string, timeZone: string): string {
  return zonedTimeToUtc(key, 23, 59, 59, 999, timeZone).toISOString()
}

/** First instant of the day `at` falls on in `timeZone`, as ISO. */
export function startOfDayISO(at: Date, timeZone: string): string {
  return zonedTimeToUtc(dayKey(at, timeZone), 0, 0, 0, 0, timeZone).toISOString()
}

export function addDays(key: string, days: number): string {
  const [y, m, d] = parseKey(key)
  const t = new Date(Date.UTC(y, m - 1, d + days))
  return `${pad(t.getUTCFullYear(), 4)}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
}

/** Whole calendar days from `from` to `to` (positive when `to` is later). */
export function daysBetween(from: string, to: string): number {
  const [y1, m1, d1] = parseKey(from)
  const [y2, m2, d2] = parseKey(to)
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000)
}

/** True when the wall clock in `timeZone` reads 23:59 at `at` (a date-only due date). */
export function isEndOfDay(at: Date, timeZone: string): boolean {
  const p = parts(at, timeZone)
  return p.hour === 23 && p.minute === 59
}

export function formatClock(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true }).format(at)
}

export function formatLongDate(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'long', day: 'numeric', month: 'long' }).format(at)
}

export function timeAgo(iso: string, now: Date): string {
  const seconds = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 1000))
  if (seconds < 60) return 'just now'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return minutes === 1 ? '1 minute ago' : `${minutes} minutes ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`
  const days = Math.round(hours / 24)
  return days === 1 ? 'yesterday' : `${days} days ago`
}

/** "Jamaica time", "New York time", "London time". */
export function zoneLabel(timeZone: string): string {
  const place = timeZone.split('/').pop() ?? timeZone
  return `${place.replace(/_/g, ' ')} time`
}

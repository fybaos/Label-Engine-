// Money is whole cents (minor units) everywhere in Fyba OS. This file is the
// only place that turns it into text and back.

/** Currencies offered first in pickers. Any ISO code works in the database. */
export const CURRENCIES = ['USD', 'JMD', 'GBP', 'EUR', 'CAD', 'TTD', 'BBD', 'XCD'] as const

const MAX_UNITS = 1_000_000_000

/**
 * Reads what someone typed: "1,500.50" -> 150050, "$25 000" -> 2500000,
 * "JMD 7500" -> 750000. Empty, negative or malformed input -> null.
 */
export function parseMoney(text: string): number | null {
  const trimmed = text.trim()
  if (!trimmed || trimmed.includes('-')) return null
  const digits = trimmed.replace(/[^\d.,]/g, '').replace(/,/g, '')
  if (!/^\d+(\.\d{0,2})?$/.test(digits) && !/^\.\d{1,2}$/.test(digits)) return null
  const [whole = '0', fraction = ''] = digits.split('.')
  const units = Number(whole || '0')
  if (units > MAX_UNITS) return null
  return units * 100 + Number((fraction + '00').slice(0, 2))
}

/** "$150", "$1,500.50", "JMD 25,000", "£40". Whole amounts drop the cents. */
export function formatMoney(cents: number, currency: string): string {
  const whole = Number.isInteger(cents / 100)
  const amount = cents / 100
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      currencyDisplay: 'symbol',
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: 2,
    })
      .format(amount)
      .replace(/ /g, ' ')
  } catch {
    return `${currency} ${amount.toFixed(whole ? 0 : 2)}`
  }
}

/** The value to put back in a text box: 150050 -> "1500.50", 150000 -> "1500". */
export function moneyInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return ''
  return Number.isInteger(cents / 100) ? String(cents / 100) : (cents / 100).toFixed(2)
}

/** Adds up amounts per currency: [{USD: 15000}, ...] for "owed to you" lines. */
export function sumByCurrency(items: { currency: string; cents: number }[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const { currency, cents } of items) out.set(currency, (out.get(currency) ?? 0) + cents)
  return out
}

/** "$300 and JMD 25,000" */
export function formatTotals(totals: Map<string, number>): string {
  const parts = [...totals.entries()].filter(([, cents]) => cents !== 0).map(([currency, cents]) => formatMoney(cents, currency))
  if (parts.length <= 1) return parts[0] ?? formatMoney(0, 'USD')
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}

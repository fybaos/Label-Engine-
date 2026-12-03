// Countries and currencies for reggae and dancehall's main markets.
// Any other ISO code still works; these are just the quick picks.

export const COUNTRY_CODES = [
  'JM', 'US', 'GB', 'CA', 'TT', 'BB', 'BS', 'KY', 'AG', 'LC', 'VC', 'GD', 'DM', 'KN', 'GY', 'BZ',
  'HT', 'DO', 'PR', 'CU', 'PA', 'CR', 'CO', 'MX', 'BR', 'FR', 'DE', 'NL', 'BE', 'IT', 'ES', 'PT',
  'CH', 'AT', 'SE', 'NO', 'DK', 'FI', 'PL', 'IE', 'JP', 'KR', 'AU', 'NZ', 'NG', 'GH', 'KE', 'UG',
  'TZ', 'ZA', 'ZW', 'ZM', 'SN', 'CI', 'IN', 'AE',
] as const

export const CURRENCY_CODES = [
  'USD', 'JMD', 'GBP', 'EUR', 'CAD', 'TTD', 'BBD', 'XCD', 'BSD', 'KYD', 'AUD', 'NZD', 'JPY',
  'NGN', 'GHS', 'KES', 'ZAR', 'BRL', 'MXN', 'SEK', 'NOK', 'DKK', 'CHF',
] as const

const regionNames = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' })
  } catch {
    return null
  }
})()

const currencyNames = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'currency' })
  } catch {
    return null
  }
})()

export function countryName(code: string | null | undefined): string {
  if (!code) return ''
  try {
    return regionNames?.of(code) ?? code
  } catch {
    return code
  }
}

export function currencyName(code: string): string {
  try {
    return currencyNames?.of(code) ?? code
  } catch {
    return code
  }
}

export function countryOptions(): { code: string; name: string }[] {
  return COUNTRY_CODES.map((code) => ({ code, name: countryName(code) })).sort((a, b) => a.name.localeCompare(b.name))
}

export function timeZoneOptions(current?: string): string[] {
  let zones: string[] = []
  try {
    zones = Intl.supportedValuesOf('timeZone')
  } catch {
    zones = []
  }
  const set = new Set(zones)
  set.add('UTC')
  if (current) set.add(current)
  return [...set].sort()
}

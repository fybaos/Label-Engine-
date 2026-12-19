import { describe, expect, it } from 'vitest'
import {
  isPayLink,
  ledgerNet,
  monthStart,
  owedOnStatement,
  parsePercent,
  parseRate,
  paypalMeLink,
  periodLabel,
  statementLabel,
  suggestPeriod,
  type LedgerEntry,
} from './royalties'

function entry(partial: Partial<LedgerEntry>): LedgerEntry {
  return {
    id: 'e',
    org_id: 'o',
    artist_id: 'a',
    kind: 'expense',
    category: 'other',
    description: 'x',
    occurred_on: '2026-01-10',
    currency: 'USD',
    amount_minor: 1000,
    fx_rate: 1,
    fx_date: '2026-01-10',
    fx_source: null,
    base_minor: 1000,
    recoupable: false,
    statement_id: null,
    reverses: null,
    reference: null,
    created_at: '2026-01-10T00:00:00Z',
    ...partial,
  }
}

describe('statement labels', () => {
  it('numbers approved statements and calls the rest drafts', () => {
    expect(statementLabel({ number: 7 })).toBe('S-0007')
    expect(statementLabel({ number: null })).toBe('Draft')
  })

  it('names periods the short way', () => {
    expect(periodLabel('2026-01-01', '2026-03-01')).toBe('Jan to Mar 2026')
    expect(periodLabel('2026-03-01', '2026-03-01')).toBe('Mar 2026')
    expect(periodLabel('2025-11-01', '2026-01-01')).toBe('Nov 2025 to Jan 2026')
  })
})

describe('suggestPeriod', () => {
  it('picks the last whole quarter when there is no statement yet', () => {
    expect(suggestPeriod('quarterly', '2026-12-19', null)).toEqual({ from: '2026-07', to: '2026-09' })
    expect(suggestPeriod('quarterly', '2026-01-05', null)).toEqual({ from: '2025-10', to: '2025-12' })
  })

  it('follows on from the last statement', () => {
    expect(suggestPeriod('quarterly', '2026-12-19', '2026-09-01')).toEqual({ from: '2026-10', to: '2026-12' })
    expect(suggestPeriod('monthly', '2026-12-19', '2026-12-01')).toEqual({ from: '2027-01', to: '2027-01' })
  })

  it('handles months and halves', () => {
    expect(suggestPeriod('monthly', '2026-03-02', null)).toEqual({ from: '2026-02', to: '2026-02' })
    expect(suggestPeriod('semiannual', '2026-12-19', null)).toEqual({ from: '2026-01', to: '2026-06' })
  })
})

describe('input', () => {
  it('reads months', () => {
    expect(monthStart('2026-03')).toBe('2026-03-01')
    expect(monthStart('2026-13')).toBeNull()
    expect(monthStart('March')).toBeNull()
  })

  it('reads exchange rates', () => {
    expect(parseRate('158.4')).toBe(158.4)
    expect(parseRate('1,580')).toBe(1580)
    expect(parseRate('.0063')).toBe(0.0063)
    expect(parseRate('0')).toBeNull()
    expect(parseRate('-2')).toBeNull()
    expect(parseRate('abc')).toBeNull()
  })

  it('reads royalty shares', () => {
    expect(parsePercent('18')).toBe(18)
    expect(parsePercent('18.5%')).toBe(18.5)
    expect(parsePercent('100')).toBe(100)
    expect(parsePercent('101')).toBeNull()
    expect(parsePercent('1.234')).toBeNull()
  })
})

describe('the ledger', () => {
  it('leaves reversed pairs out of the total', () => {
    const entries = [
      entry({ id: 'in', kind: 'income', base_minor: 50000 }),
      entry({ id: 'out', kind: 'expense', base_minor: 20000 }),
      entry({ id: 'typo', kind: 'expense', base_minor: 99999 }),
      entry({ id: 'fix', kind: 'reversal', reverses: 'typo', base_minor: 99999 }),
    ]
    expect(ledgerNet(entries)).toBe(30000)
  })

  it('works out what is still owed on a statement', () => {
    const statement = { id: 's', payable_minor: 10000, status: 'approved' as const }
    const entries = [
      entry({ id: 'p1', kind: 'payout', statement_id: 's', amount_minor: 4000 }),
      entry({ id: 'p2', kind: 'payout', statement_id: 's', amount_minor: 6000 }),
      entry({ id: 'r2', kind: 'reversal', reverses: 'p2', statement_id: 's', amount_minor: 6000 }),
    ]
    expect(owedOnStatement(statement, entries)).toBe(6000)
    expect(owedOnStatement({ ...statement, status: 'draft' }, entries)).toBe(0)
  })
})

describe('paying from the client link', () => {
  it('builds PayPal.me links with the amount', () => {
    expect(paypalMeLink('fybastudio', 15000, 'usd')).toBe('https://paypal.me/fybastudio/150USD')
    expect(paypalMeLink('fybastudio', 15050, 'USD')).toBe('https://paypal.me/fybastudio/150.50USD')
    expect(paypalMeLink('fybastudio', 0, 'USD')).toBe('https://paypal.me/fybastudio')
    expect(paypalMeLink('bad name!', 100, 'USD')).toBeNull()
    expect(paypalMeLink(null, 100, 'USD')).toBeNull()
  })

  it('only takes https pay links', () => {
    expect(isPayLink('https://wipayfinancial.com/pay/abc')).toBe(true)
    expect(isPayLink('http://example.com')).toBe(false)
    expect(isPayLink('https://has space.com')).toBe(false)
  })
})

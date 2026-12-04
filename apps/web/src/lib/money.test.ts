import { describe, expect, it } from 'vitest'
import { formatMoney, formatTotals, moneyInput, parseMoney, sumByCurrency } from './money'

describe('parseMoney', () => {
  it('reads what people type', () => {
    expect(parseMoney('150')).toBe(15000)
    expect(parseMoney('1,500.50')).toBe(150050)
    expect(parseMoney('$25 000')).toBe(2500000)
    expect(parseMoney('JMD 7500')).toBe(750000)
    expect(parseMoney('12.5')).toBe(1250)
    expect(parseMoney('.75')).toBe(75)
  })

  it('refuses nonsense, negatives and too many decimals', () => {
    expect(parseMoney('')).toBeNull()
    expect(parseMoney('abc')).toBeNull()
    expect(parseMoney('-20')).toBeNull()
    expect(parseMoney('1.234')).toBeNull()
    expect(parseMoney('1.2.3')).toBeNull()
  })
})

describe('formatMoney', () => {
  it('drops cents on whole amounts and keeps them otherwise', () => {
    expect(formatMoney(15000, 'USD')).toBe('$150')
    expect(formatMoney(150050, 'USD')).toBe('$1,500.50')
    expect(formatMoney(4000, 'GBP')).toBe('£40')
  })

  it('never confuses Jamaican and US dollars', () => {
    expect(formatMoney(2500000, 'JMD')).toBe('JMD 25,000')
  })

  it('round-trips through the text box', () => {
    expect(moneyInput(150050)).toBe('1500.50')
    expect(moneyInput(150000)).toBe('1500')
    expect(moneyInput(null)).toBe('')
    expect(parseMoney(moneyInput(123456))).toBe(123456)
  })
})

describe('totals across currencies', () => {
  it('adds per currency and lists them', () => {
    const totals = sumByCurrency([
      { currency: 'USD', cents: 10000 },
      { currency: 'JMD', cents: 2500000 },
      { currency: 'USD', cents: 5000 },
    ])
    expect(totals.get('USD')).toBe(15000)
    expect(formatTotals(totals)).toBe('$150 and JMD 25,000')
  })
})

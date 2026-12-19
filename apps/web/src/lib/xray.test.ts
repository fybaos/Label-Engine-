import { describe, expect, it } from 'vitest'
import { xray } from './xray'

const deal = `This Agreement is governed by the laws of England and Wales. The Term of this agreement is a term of three (3) years.
Artist hereby assigns to Label all rights in the Masters throughout the universe in perpetuity.
All recording costs are recoupable and may be cross-collateralized against any royalties. Label shall pay Artist 18% of net receipts.
Label may use Artist's name and likeness. An advance of US$5,000 is payable on signature.`

describe('contract X-ray', () => {
  it('finds the clauses that matter, worst first', () => {
    const report = xray(deal)
    const ids = report.findings.map((f) => f.id)
    expect(ids.slice(0, 3).sort()).toEqual(['assign', 'cross', 'perpetuity'])
    expect(ids).toContain('recoup')
    expect(ids).toContain('name')
    expect(report.findings.find((f) => f.id === 'perpetuity')?.quote).toContain('in perpetuity')
  })

  it('pulls out the term, percentages, law and amounts', () => {
    const facts = Object.fromEntries(xray(deal).facts.map((f) => [f.label, f.value]))
    expect(facts.Term).toBe('three (3) years')
    expect(facts.Percentages).toBe('18%')
    expect(facts.Law).toBe('England')
    expect(facts.Amounts).toBe('US$5,000')
  })

  it('says what a contract leaves out', () => {
    expect(xray(deal).missing).toEqual(['Accounting and royalty statements', 'Audit rights', 'Termination'])
  })

  it('handles nothing pasted', () => {
    expect(xray('').words).toBe(0)
    expect(xray('').findings).toEqual([])
  })
})

// Phase 5, contracts: a first-pass "X-ray" of an incoming contract. It reads
// the pasted text in the browser (nothing leaves the device), finds the
// clauses that most often hurt independent artists and producers, and says
// in plain words what each one does. It is a checklist for the conversation
// with a lawyer, not legal advice. The AI review and the attorney's clause
// library from the build plan slot in behind the same report later.

export type Severity = 'high' | 'medium' | 'info'

export interface XrayFinding {
  id: string
  severity: Severity
  title: string
  meaning: string
  quote: string
}

export interface XrayReport {
  findings: XrayFinding[]
  facts: { label: string; value: string }[]
  missing: string[]
  words: number
}

interface Rule {
  id: string
  severity: Severity
  title: string
  meaning: string
  pattern: RegExp
}

const RULES: Rule[] = [
  { id: 'perpetuity', severity: 'high', title: 'Forever', meaning: 'Rights are taken with no end date. Ask for a fixed term or a reversion date.', pattern: /\bin perpetuity\b|\bperpetual(ly)?\b|\bfor all time\b/i },
  { id: 'universe', severity: 'medium', title: 'Whole world, every format', meaning: 'Covers every country and formats not invented yet. Fine for distribution; check it for publishing and likeness.', pattern: /throughout the (universe|world)|\bthe universe\b|now known or hereafter (devised|invented)/i },
  { id: '360', severity: 'high', title: 'Share of all income (360)', meaning: 'They take a cut of shows, merch, brand deals or publishing, not only record sales.', pattern: /\b360\b|all (of )?(artist'?s?|your) (gross )?(income|revenue|earnings)|ancillary (income|rights)|multiple rights/i },
  { id: 'cross', severity: 'high', title: 'Cross-collateralised', meaning: 'Costs on one project are recouped from your money on another, so you may never see royalties.', pattern: /cross[- ]?collaterali[sz]/i },
  { id: 'recoup', severity: 'medium', title: 'Recoupable costs', meaning: 'Money spent on you comes back out of your royalties first. Ask for a list and a cap.', pattern: /\brecoup(able|ment|ed)?\b/i },
  { id: 'controlled', severity: 'medium', title: 'Controlled composition', meaning: 'Caps or cuts the mechanical rate paid on songs you wrote.', pattern: /controlled composition/i },
  { id: 'exclusive', severity: 'medium', title: 'Exclusive', meaning: 'You can’t do the same kind of work for anyone else during the term.', pattern: /\bexclusive(ly)?\b(?!\s+licen[cs]e\s+fee)/i },
  { id: 'options', severity: 'medium', title: 'Options are theirs', meaning: 'They can extend the deal; you can’t. Count the most it could run to.', pattern: /\boption(s)? (period|to extend|to renew)|irrevocable option|exercise (its|the|such) option/i },
  { id: 'assign', severity: 'high', title: 'Ownership transferred', meaning: 'You hand over copyright, not just a licence. Ask for a licence or a reversion.', pattern: /\bassign(s|ment)? (all|to)|hereby (assigns?|transfers?)|work(s)? (made )?for hire|works? made for hire/i },
  { id: 'name', severity: 'medium', title: 'Name and likeness', meaning: 'They can use your name, image and voice. Check where, for what and for how long.', pattern: /name(s)?,? (and |or )?likeness|\blikeness\b|\bbiograph/i },
  { id: 'keyperson', severity: 'info', title: 'Key person', meaning: 'Good for you if it lets you leave when a named person leaves them.', pattern: /key (person|man|woman|member)/i },
  { id: 'audit', severity: 'info', title: 'Audit rights', meaning: 'Lets you check their books. Look at how often and how far back.', pattern: /\baudit\b|inspect (the|its) books/i },
  { id: 'reversion', severity: 'info', title: 'Rights come back', meaning: 'Good: rights return to you at some point. Check when and on what conditions.', pattern: /\brevert(s|ed)?\b|\breversion\b/i },
  { id: 'arbitration', severity: 'info', title: 'Disputes go to arbitration', meaning: 'Fights are settled privately, often where they are. Check the place and who pays.', pattern: /\barbitrat/i },
  { id: 'nocomp', severity: 'medium', title: 'Re-record restriction', meaning: 'You can’t record these songs again for someone else for a while.', pattern: /re-?record(ing)? restriction|shall not re-?record/i },
  { id: 'advance', severity: 'info', title: 'Advance', meaning: 'An advance is a loan against your royalties, not a fee. Check what it recoups from.', pattern: /\badvance(s)?\b/i },
]

const EXPECTED: { label: string; pattern: RegExp }[] = [
  { label: 'Accounting and royalty statements', pattern: /statement|account(ing)? (period|statement)/i },
  { label: 'Audit rights', pattern: /\baudit\b/i },
  { label: 'Termination', pattern: /terminat/i },
  { label: 'Governing law', pattern: /governing law|governed by the laws/i },
]

/** The sentence around a match, trimmed to about 220 characters. */
function quoteAround(text: string, index: number, length: number): string {
  const before = text.lastIndexOf('.', index)
  const after = text.indexOf('.', index + length)
  const start = before < 0 ? 0 : before + 1
  const end = after < 0 ? text.length : after + 1
  let quote = text.slice(start, end).replace(/\s+/g, ' ').trim()
  if (quote.length > 220) {
    const offset = Math.max(0, index - start - 80)
    quote = `${offset ? '…' : ''}${quote.slice(offset, offset + 200).trim()}…`
  }
  return quote
}

function firstMatch(text: string, pattern: RegExp): string | null {
  const m = pattern.exec(text)
  return m ? (m[1] ?? m[0]).trim() : null
}

export function xray(text: string): XrayReport {
  const clean = text.replace(/\r/g, '')
  const findings: XrayFinding[] = []
  for (const rule of RULES) {
    const m = rule.pattern.exec(clean)
    if (m) findings.push({ id: rule.id, severity: rule.severity, title: rule.title, meaning: rule.meaning, quote: quoteAround(clean, m.index, m[0].length) })
  }
  const order: Record<Severity, number> = { high: 0, medium: 1, info: 2 }
  findings.sort((a, b) => order[a.severity] - order[b.severity])

  const facts: { label: string; value: string }[] = []
  const termMatch = /\b([\w-]+(?:\s\(\d+\))?)\s(years?|months?)\b(?=[^.]{0,60}\b(?:term|from the date)\b)|\bterm[^.]{0,60}?\b([\w-]+(?:\s\(\d+\))?)\s(years?|months?)\b/i.exec(clean)
  if (termMatch) {
    const amount = termMatch[1] ?? termMatch[3]
    const unit = termMatch[2] ?? termMatch[4]
    facts.push({ label: 'Term', value: `${amount} ${unit}` })
  }
  const percents = [...new Set([...clean.matchAll(/(\d{1,2}(?:\.\d+)?)\s?(%|percent|per cent)/gi)].map((m) => `${m[1]}%`))]
  if (percents.length) facts.push({ label: 'Percentages', value: percents.slice(0, 6).join(', ') })
  const law = firstMatch(clean, /governed by (?:and construed in accordance with )?the laws? of ([A-Z][\w\s,]{2,40}?)(?:[.,;]|\s+and\b)/)
  if (law) facts.push({ label: 'Law', value: law })
  const money = [...new Set([...clean.matchAll(/(?:US\$|J\$|\$|£|€|USD|JMD|GBP|EUR)\s?\d[\d,]*(?:\.\d{2})?/g)].map((m) => m[0].replace(/\s+/g, ' ')))]
  if (money.length) facts.push({ label: 'Amounts', value: money.slice(0, 6).join(', ') })

  const missing = EXPECTED.filter((e) => !e.pattern.test(clean)).map((e) => e.label)
  const words = clean.trim() ? clean.trim().split(/\s+/).length : 0
  return { findings, facts, missing, words }
}

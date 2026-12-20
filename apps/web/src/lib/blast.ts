// Email to fans: row shapes, the text each fan gets, and the unsubscribe page.

export type BlastStatus = 'draft' | 'sending' | 'sent' | 'failed'

export interface FanBlast {
  id: string
  org_id: string
  artist_id: string
  release_id: string | null
  subject: string
  body: string
  countries: string[]
  status: BlastStatus
  sent_count: number
  failed_count: number
  error: string | null
  created_at: string
  sent_at: string | null
}

export const BLAST_COLUMNS = 'id, org_id, artist_id, release_id, subject, body, countries, status, sent_count, failed_count, error, created_at, sent_at'

export const BLAST_STATUS_LABELS: Record<BlastStatus, string> = {
  draft: 'Draft',
  sending: 'Sending',
  sent: 'Sent',
  failed: 'Didn’t send',
}

/** {name} becomes the fan's first name, or "there". */
export function personalise(body: string, name: string | null): string {
  const first = name?.trim().split(/\s+/)[0] ?? ''
  return body.replace(/\{name\}/gi, first || 'there')
}

/** The plain-text email: the message, then why they got it and how to leave. */
export function blastText(body: string, name: string | null, artist: string, unsubscribeUrl: string): string {
  return `${personalise(body, name).trim()}\n\n—\nYou're getting this because you signed up for ${artist}'s music.\nUnsubscribe: ${unsubscribeUrl}\n`
}

/** Starter text for a release-day email. */
export function draftBlast(input: { artist: string; title: string | null; link: string | null; releaseDate: string | null }): { subject: string; body: string } {
  const song = input.title ? `"${input.title}"` : 'the new song'
  const when = input.releaseDate ? ` on ${input.releaseDate}` : ''
  return {
    subject: input.title ? `${input.title} is out` : `New music from ${input.artist}`,
    body: `Hi {name},\n\n${song} by ${input.artist} is out${when}.${input.link ? `\n\nListen here: ${input.link}` : ''}\n\nIf it's your vibe, save it and share it with one friend. That's the biggest help.\n\n${input.artist}`,
  }
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c)
}

export function unsubscribePage(input: { state: 'ask' | 'done' | 'unknown' | 'error'; artist: string | null }): string {
  const text = {
    ask: ['Stop these emails?', 'You won’t get any more email from this list.'],
    done: ['You’re off the list', input.artist ? `You won’t get more email about ${input.artist}.` : 'You won’t get more email from this list.'],
    unknown: ['This link has expired', 'There’s nothing to unsubscribe from here.'],
    error: ['That didn’t work', 'Try again in a minute.'],
  }[input.state] as [string, string]
  const button = input.state === 'ask' || input.state === 'error'
    ? '<form method="post"><button type="submit">Unsubscribe</button></form>'
    : ''
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${escapeHtml(text[0])}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;background:#fafaf9;color:#1c1917}
main{max-width:22rem;padding:2rem;text-align:center}h1{font-size:1.25rem;margin:0 0 .5rem}p{color:#57534e;margin:0 0 1.5rem}
button{font:inherit;font-weight:600;padding:.6rem 1.4rem;border-radius:.6rem;border:0;background:#1c1917;color:#fff;cursor:pointer}
@media (prefers-color-scheme:dark){body{background:#0c0a09;color:#f5f5f4}p{color:#a8a29e}button{background:#f5f5f4;color:#0c0a09}}</style></head>
<body><main><h1>${escapeHtml(text[0])}</h1><p>${escapeHtml(text[1])}</p>${button}</main></body></html>`
}

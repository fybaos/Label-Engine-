// Fill-in documents for the music business: agreements, letters and press
// text. Each one is a starting point written in plain words, not legal
// advice; the screen says to have a lawyer read anything before it's signed.

export interface TemplateField {
  key: string
  label: string
  hint?: string
  long?: boolean
}

export interface Template {
  id: string
  title: string
  blurb: string
  kind: 'agreement' | 'letter' | 'press'
  fields: TemplateField[]
  /** Builds the text. Blank fields show as ________ so nothing is silently skipped. */
  render: (v: Record<string, string>) => string
}

const BLANK = '________'

/** The value, or a blank line to fill in by hand. */
export function val(v: Record<string, string>, key: string): string {
  const text = (v[key] ?? '').trim()
  return text || BLANK
}

const SIGN = (a: string, b: string) => `

Signed:

${a}
Signature: ____________________   Date: __________


${b}
Signature: ____________________   Date: __________
`

export const TEMPLATES: readonly Template[] = [
  {
    id: 'producer',
    title: 'Producer agreement',
    blurb: 'For a beat or production: fee, royalty, publishing share and credit.',
    kind: 'agreement',
    fields: [
      { key: 'producer', label: 'Producer' },
      { key: 'artist', label: 'Artist or label' },
      { key: 'song', label: 'Song title' },
      { key: 'fee', label: 'Fee', hint: 'For example US$500' },
      { key: 'royalty', label: 'Producer royalty on the master', hint: 'For example 3% of retail, or 20% of net' },
      { key: 'publishing', label: 'Producer’s share of the songwriting', hint: 'For example 50% of the music side' },
      { key: 'credit', label: 'Credit line', hint: 'For example Produced by Fyba' },
      { key: 'rights', label: 'Rights', hint: 'Exclusive, or a non-exclusive lease' },
    ],
    render: (v) => `PRODUCER AGREEMENT

This agreement is between ${val(v, 'producer')} ("Producer") and ${val(v, 'artist')} ("Artist") for the song "${val(v, 'song')}" ("the Song").

1. Work. Producer has made the beat and production for the Song and delivers the final files (stems and a full mix) to Artist.

2. Fee. Artist pays Producer ${val(v, 'fee')}, due before the files are delivered unless both agree otherwise in writing.

3. Royalty. Producer earns ${val(v, 'royalty')} from the master recording of the Song, paid from the first stream or sale unless both agree in writing that it starts after costs are recouped. Artist sends Producer a statement and payment at least twice a year.

4. Songwriting. Producer is a writer of the Song and owns ${val(v, 'publishing')}. Both parties register the Song with their collecting societies (for example JACAP, ASCAP, BMI or PRS) using these shares.

5. Rights. ${val(v, 'rights')}. Producer confirms the beat is original or that every sample in it is cleared.

6. Credit. Wherever credits are shown, Producer is credited as "${val(v, 'credit')}".

7. SoundExchange and neighbouring rights. Artist signs a letter of direction so Producer can be paid their share of digital performance royalties where that applies.

8. Changes. Any change to this agreement must be in writing and signed by both.
${SIGN(`Producer: ${val(v, 'producer')}`, `Artist: ${val(v, 'artist')}`)}`,
  },
  {
    id: 'feature',
    title: 'Feature agreement',
    blurb: 'For a guest verse: fee, writer share, credit and approval.',
    kind: 'agreement',
    fields: [
      { key: 'featured', label: 'Featured artist' },
      { key: 'main', label: 'Main artist or label' },
      { key: 'song', label: 'Song title' },
      { key: 'fee', label: 'Fee', hint: 'Or write None' },
      { key: 'writer', label: 'Featured artist’s writer share', hint: 'For example 20% of the lyrics side' },
      { key: 'master', label: 'Royalty on the master', hint: 'For example 15% of net, or None' },
      { key: 'deadline', label: 'Verse due by' },
    ],
    render: (v) => `FEATURE AGREEMENT

Between ${val(v, 'featured')} ("Featured Artist") and ${val(v, 'main')} ("Main Artist") for the song "${val(v, 'song')}".

1. The verse. Featured Artist records a verse and delivers the dry vocals by ${val(v, 'deadline')}.

2. Fee. Main Artist pays ${val(v, 'fee')} when the vocals are delivered.

3. Writer share. Featured Artist is a writer of the Song and owns ${val(v, 'writer')}. Both register the Song with their collecting societies using these shares.

4. Master. Featured Artist earns ${val(v, 'master')} from the master recording.

5. Name and credit. Main Artist may use Featured Artist's name and approved photos to promote the Song. The credit reads "${val(v, 'main')} feat. ${val(v, 'featured')}".

6. Approval. Main Artist sends the final mix before release. Featured Artist answers within 5 days or the mix counts as approved.

7. Other versions. Remixes or edits that use the verse need Featured Artist's written OK.
${SIGN(`Featured Artist: ${val(v, 'featured')}`, `Main Artist: ${val(v, 'main')}`)}`,
  },
  {
    id: 'booking',
    title: 'Show booking agreement',
    blurb: 'Fee, deposit, set time, rider and what happens if it’s cancelled.',
    kind: 'agreement',
    fields: [
      { key: 'artist', label: 'Artist' },
      { key: 'promoter', label: 'Promoter' },
      { key: 'event', label: 'Event and venue' },
      { key: 'date', label: 'Date and set time' },
      { key: 'fee', label: 'Fee' },
      { key: 'deposit', label: 'Deposit', hint: 'For example 50% within 7 days of signing' },
      { key: 'travel', label: 'Travel and hotel', hint: 'Who pays and for how many people' },
      { key: 'rider', label: 'Rider', long: true, hint: 'Sound, backline, hospitality' },
    ],
    render: (v) => `PERFORMANCE AGREEMENT

Between ${val(v, 'promoter')} ("Promoter") and ${val(v, 'artist')} ("Artist").

1. Show. Artist performs at ${val(v, 'event')} on ${val(v, 'date')}.

2. Fee. Promoter pays ${val(v, 'fee')}. Deposit: ${val(v, 'deposit')}. The balance is paid in full before Artist goes on stage.

3. Travel. ${val(v, 'travel')}.

4. Rider. Promoter provides:
${val(v, 'rider')}

5. Cancellation. If Promoter cancels within 30 days of the show, the deposit is kept by Artist. If Artist cancels without a good reason, the deposit is returned. Neither side owes anything if the show can't happen because of weather, government order or another event outside their control.

6. Recording. The show may not be recorded or streamed for sale without Artist's written OK.

7. Billing. Artist is billed as agreed on all promotion, and Promoter sends flyers for approval before they go out.
${SIGN(`Promoter: ${val(v, 'promoter')}`, `Artist: ${val(v, 'artist')}`)}`,
  },
  {
    id: 'clearance',
    title: 'Sample or riddim clearance request',
    blurb: 'A short letter asking the owner for permission and terms.',
    kind: 'letter',
    fields: [
      { key: 'owner', label: 'To (owner or label)' },
      { key: 'original', label: 'Original song or riddim' },
      { key: 'part', label: 'Part used', hint: 'For example the first 8 bars of the bassline' },
      { key: 'song', label: 'Your song title' },
      { key: 'artist', label: 'Your artist' },
      { key: 'release', label: 'Planned release', hint: 'Date and where: streaming, vinyl, sync' },
      { key: 'sender', label: 'Your name and contact' },
    ],
    render: (v) => `Dear ${val(v, 'owner')},

I'm writing to ask permission to use ${val(v, 'part')} from "${val(v, 'original')}" in a new song, "${val(v, 'song')}" by ${val(v, 'artist')}.

We plan to release it ${val(v, 'release')}. I'm happy to send the track so you can hear exactly how it's used.

Could you tell me your terms for the master and the publishing? For example a fee, a share of the song, or both. If someone else controls either side, I'd be grateful for their contact.

Thank you for your time. I look forward to hearing from you.

${val(v, 'sender')}`,
  },
  {
    id: 'press',
    title: 'Press release',
    blurb: 'For a new single, EP or video, ready to send to blogs and radio.',
    kind: 'press',
    fields: [
      { key: 'artist', label: 'Artist' },
      { key: 'title', label: 'Release title' },
      { key: 'type', label: 'Type', hint: 'Single, EP, album or video' },
      { key: 'date', label: 'Release date' },
      { key: 'hook', label: 'One line about it', hint: 'What makes it worth writing about' },
      { key: 'quote', label: 'Quote from the artist', long: true },
      { key: 'bio', label: 'Short artist bio', long: true },
      { key: 'link', label: 'Link to listen' },
      { key: 'contact', label: 'Press contact' },
    ],
    render: (v) => `FOR IMMEDIATE RELEASE

${val(v, 'artist').toUpperCase()} RELEASES NEW ${val(v, 'type').toUpperCase()} "${val(v, 'title').toUpperCase()}"

${val(v, 'date')}: ${val(v, 'artist')} today releases "${val(v, 'title')}", ${val(v, 'hook')}.

"${val(v, 'quote')}" says ${val(v, 'artist')}.

About ${val(v, 'artist')}
${val(v, 'bio')}

Listen: ${val(v, 'link')}

Press contact: ${val(v, 'contact')}

###`,
  },
  {
    id: 'pitch',
    title: 'Playlist, DJ or radio pitch',
    blurb: 'A short email to a curator, selector or radio host.',
    kind: 'letter',
    fields: [
      { key: 'to', label: 'Their name' },
      { key: 'where', label: 'Their playlist, show or sound' },
      { key: 'artist', label: 'Artist' },
      { key: 'title', label: 'Song title' },
      { key: 'genre', label: 'Sound', hint: 'For example one-drop reggae, 92 BPM' },
      { key: 'why', label: 'Why it fits them', long: true },
      { key: 'link', label: 'Private listen link' },
      { key: 'sender', label: 'Your name' },
    ],
    render: (v) => `Subject: "${val(v, 'title')}" by ${val(v, 'artist')} for ${val(v, 'where')}

Hi ${val(v, 'to')},

I think "${val(v, 'title')}" by ${val(v, 'artist')} could sit well on ${val(v, 'where')}. It's ${val(v, 'genre')}.

${val(v, 'why')}

Listen here: ${val(v, 'link')}

Clean and dub versions are ready if you need them. Thanks for listening.

${val(v, 'sender')}`,
  },
  {
    id: 'onesheet',
    title: 'Artist one-sheet',
    blurb: 'One page that sums up the artist for promoters, labels and press.',
    kind: 'press',
    fields: [
      { key: 'artist', label: 'Artist' },
      { key: 'sound', label: 'Sound', hint: 'For example Dancehall, Afro-dancehall' },
      { key: 'from', label: 'From' },
      { key: 'bio', label: 'Short bio', long: true },
      { key: 'highlights', label: 'Highlights', long: true, hint: 'One per line: shows, plays, press' },
      { key: 'numbers', label: 'Numbers', hint: 'Monthly listeners, followers' },
      { key: 'latest', label: 'Latest release' },
      { key: 'contact', label: 'Booking and management contact' },
    ],
    render: (v) => {
      const highlights = (v.highlights ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
      return `${val(v, 'artist').toUpperCase()}
${val(v, 'sound')} · ${val(v, 'from')}

${val(v, 'bio')}

HIGHLIGHTS
${highlights.length ? highlights.map((h) => `• ${h}`).join('\n') : `• ${BLANK}`}

NUMBERS
${val(v, 'numbers')}

LATEST
${val(v, 'latest')}

CONTACT
${val(v, 'contact')}`
    },
  },
  {
    id: 'invoice',
    title: 'Simple invoice',
    blurb: 'For a feature, a beat, a show or studio time.',
    kind: 'letter',
    fields: [
      { key: 'from', label: 'From (you)', long: true, hint: 'Name, address, email' },
      { key: 'to', label: 'Bill to', long: true },
      { key: 'number', label: 'Invoice number' },
      { key: 'date', label: 'Date' },
      { key: 'items', label: 'What it’s for', long: true, hint: 'One per line: description - amount' },
      { key: 'total', label: 'Total' },
      { key: 'due', label: 'Due by' },
      { key: 'pay', label: 'How to pay', long: true },
    ],
    render: (v) => {
      const items = (v.items ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
      return `INVOICE ${val(v, 'number')}
Date: ${val(v, 'date')}

From:
${val(v, 'from')}

Bill to:
${val(v, 'to')}

${items.length ? items.map((i) => `• ${i}`).join('\n') : `• ${BLANK}`}

TOTAL: ${val(v, 'total')}
Due by: ${val(v, 'due')}

How to pay:
${val(v, 'pay')}

Thank you.`
    },
  },
]

export function templateById(id: string | undefined): Template | undefined {
  return TEMPLATES.find((t) => t.id === id)
}

/** A safe file name for the finished document. */
export function templateFileName(template: Template, v: Record<string, string>): string {
  const subject = (v.song || v.title || v.artist || v.event || v.number || '').trim()
  const base = `${template.title}${subject ? ` ${subject}` : ''}`
  return `${base.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'document'}.txt`
}

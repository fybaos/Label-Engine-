// Ask Fyba's written guides: the music business in plain words, for an
// independent reggae and dancehall producer, artiste and label working in
// every market, not just Jamaica. The same text grounds the AI answers.
//
// Written in our own words. Checked against the societies' own pages and the
// public CWR material that Royalti.io summarises in its Apache-2.0 skills
// (github.com/Royalti-io/royalti-skills). The playbooks cover the subjects of
// the six books in the build plan, in our own words; nothing is copied from
// them. General guidance, not legal advice.

export interface GuideSection {
  heading: string
  points: string[]
}

export interface Guide {
  id: string
  title: string
  /** One line under the title. */
  summary: string
  /** Who it's most for, shown as small tags. */
  roles: string[]
  sections: GuideSection[]
  /** Follow-up questions offered as chips. */
  asks: string[]
  /** For a playbook: the book whose subject it covers. Written in our own words; nothing is copied. */
  book?: { title: string; author: string; edition: string }
}

export const GUIDES: Guide[] = [
  {
    id: 'release',
    title: 'Putting out a song',
    summary: 'The eight weeks before release, and the week after.',
    roles: ['Artiste', 'Producer', 'Label', 'Manager'],
    sections: [
      {
        heading: '8 to 6 weeks out',
        points: [
          'Finish the master, the clean edit and the instrumental. Keep 24-bit WAVs.',
          'Sign the split sheet with every writer and producer before anything goes out. Shares must add up to 100%.',
          'Get the codes: an ISRC for each recording and a UPC for the release. Your distributor can issue both.',
          'Artwork at 3000 × 3000, no social handles, website addresses or "out now" text on it, or stores reject it.',
        ],
      },
      {
        heading: '6 to 4 weeks out',
        points: [
          'Deliver to your distributor (Symphonic, DistroKid and the rest). Four weeks gives stores time to approve it and you time to pitch.',
          'Register the song with your PRO and the recording with your neighbouring-rights society now, so the first plays get paid.',
          'Put your smart link live with a sign-up, so fans can pre-save and you start collecting emails.',
          'Plan the content: the hook clip, a studio clip, a meme angle and a dance or challenge idea.',
        ],
      },
      {
        heading: '4 to 1 weeks out',
        points: [
          'Pitch to Spotify editorial in Spotify for Artists. It has to be in at least 7 days before release, and earlier is better.',
          'Ask your distributor about Apple Music, Amazon, Deezer and TIDAL pitching. Those go through the distributor, not a public form.',
          'Send the song to DJs and selectors with a tracked download link, and to independent curators who don\'t charge for placement.',
          'Start teasing: 3 to 5 short posts with the hook, timed for each market you\'re aiming at.',
        ],
      },
      {
        heading: 'Release week and after',
        points: [
          'Release on a Friday. Post the moment it\'s live and pin the smart link everywhere.',
          'Email your fan list on release day, and again when there\'s news.',
          'Post every day for the first two weeks. Reuse what works: if a clip takes off, make three more like it.',
          'Check the numbers after week one: which country, which platform, which clip. Put your effort where it\'s moving.',
        ],
      },
    ],
    asks: ['How early should I deliver to Symphonic?', 'What should my Spotify pitch say?', 'What do I post release week?'],
  },
  {
    id: 'royalties',
    title: 'How royalties reach you',
    summary: 'Two copyrights in every song, and the five ways money comes from them.',
    roles: ['Artiste', 'Producer', 'Songwriter', 'Label', 'Lawyer'],
    sections: [
      {
        heading: 'Two copyrights',
        points: [
          'The song (the composition: melody and lyrics) belongs to the writers and their publishers.',
          'The recording (the master) belongs to whoever paid for it or made it: the label, or you if you\'re independent.',
          'On a riddim, the riddim producer usually owns that master and shares the composition with each vocalist.',
          'Every stream earns money on both sides. Most independents only ever collect the master side, which is leaving money behind.',
        ],
      },
      {
        heading: 'Master money',
        points: [
          'Streaming and download income from stores comes through your distributor, after its cut.',
          'Neighbouring rights pay the recording when it\'s played on radio, TV, in clubs and on US digital radio. SoundExchange covers US digital radio (Pandora, SiriusXM, webcasts). JAMMS covers Jamaica, PPL the UK, and each country has its own society.',
          'Producers can get a share of SoundExchange money through a letter of direction signed by the artist.',
        ],
      },
      {
        heading: 'Song money',
        points: [
          'Performance royalties are paid by PROs when the song is played publicly or streamed: BMI or ASCAP in the US, JACAP in Jamaica, PRS in the UK, SOCAN in Canada. The writer share comes straight to you; the publisher share goes to your publisher, or to you if you register your own publishing.',
          'Mechanical royalties are paid when the song is reproduced, which includes streams. In the US, The MLC collects them for streaming. Elsewhere a publisher or an admin such as Songtrust collects them for you.',
          'Sync fees come when a song is used in film, TV, ads or games. Both the song and the master must agree.',
          'YouTube pays both sides too: the master through Content ID, the song through your publisher or admin.',
        ],
      },
      {
        heading: 'What to do now',
        points: [
          'Join a PRO as a writer, and set up your own publishing name or use an admin so the publisher share is collected.',
          'Register every song and recording before release.',
          'Keep a signed split sheet for every song. Every society asks who owns what.',
        ],
      },
    ],
    asks: ['What is a mechanical royalty?', 'Do I need a publisher?', 'How do I get paid when my song plays in the UK?'],
  },
  {
    id: 'register',
    title: 'Registering a song',
    summary: 'The codes, the societies and the order to do it in.',
    roles: ['Songwriter', 'Producer', 'Artiste', 'Label'],
    sections: [
      {
        heading: 'The codes',
        points: [
          'ISRC: one per recording. Your distributor issues it, and it follows the recording everywhere.',
          'UPC: one per release (single, EP or album).',
          'IPI (also called CAE): your number as a writer or publisher, given by your PRO when you join.',
          'ISWC: one per song, given by the PRO system once a song is registered.',
        ],
      },
      {
        heading: 'Where to register',
        points: [
          'Your PRO (BMI, ASCAP, JACAP, PRS and so on): register the song with every writer, publisher and their shares.',
          'The MLC: register the song for US streaming mechanicals, or let your admin do it.',
          'SoundExchange: register as featured artist and as the master\'s rights owner, and file letters of direction for producers.',
          'Your local neighbouring-rights society (JAMMS in Jamaica, PPL in the UK): register the recording and everyone who played on it.',
          'YouTube Content ID: through your distributor, but only on recordings you fully control. Riddims and samples cause wrong claims.',
        ],
      },
      {
        heading: 'Publishers and bulk registration',
        points: [
          'Publishers register works in bulk with a CWR file (Common Works Registration). In North America, MusicMark lets one file reach ASCAP, BMI and SOCAN together.',
          'The full CWR specification isn\'t public; your PRO\'s CWR contact supplies it. Most independents use the society\'s website or an admin instead.',
          'An admin (Songtrust and others) registers your songs with societies worldwide for a fee or a share. Worth it once you release often or earn abroad.',
        ],
      },
      {
        heading: 'Order of work',
        points: [
          'Split sheet signed, then ISRC and UPC, then PRO, then The MLC, then SoundExchange and your neighbouring-rights society, then deliver.',
          'Fyba OS fills in the society files for you from your splits (Songs → Society files).',
        ],
      },
    ],
    asks: ['How do I register with JACAP?', 'What is a letter of direction?', 'Should I use Songtrust?'],
  },
  {
    id: 'copyright',
    title: 'Copyright, samples and riddims',
    summary: 'What you own, what you need to clear, and how riddim deals usually work.',
    roles: ['Producer', 'Songwriter', 'Lawyer', 'Artiste'],
    sections: [
      {
        heading: 'Owning it',
        points: [
          'Copyright exists as soon as a song or recording is fixed, written down or recorded. You don\'t need to file anything to own it.',
          'Registering it (for example with the US Copyright Office) makes it much easier to enforce, and in the US it\'s needed before you can sue.',
          'Keep proof: dated session files, stems, emails and split sheets.',
        ],
      },
      {
        heading: 'Samples and interpolations',
        points: [
          'A sample uses part of someone\'s recording: you need permission from the master owner and the song\'s publishers.',
          'An interpolation replays or re-sings part of someone\'s song: you need permission from the song\'s publishers only.',
          'Clear before release. Uncleared samples get songs taken down and money frozen.',
        ],
      },
      {
        heading: 'Riddims',
        points: [
          'The riddim producer usually owns the riddim master and a share of each song written on it, often 50% of the composition.',
          'Each vocalist owns their lyrics and melody share. Write the split down for every voicing.',
          'Versions (clean, instrumental, dub, sped-up) share the same song and need their own ISRC each.',
        ],
      },
    ],
    asks: ['How much publishing does a riddim producer take?', 'Can I use a sample if it\'s under 5 seconds?', 'Do I need to register copyright in Jamaica?'],
  },
  {
    id: 'deals',
    title: 'Deals and contracts',
    summary: 'The common deals, what\'s normal, and what to watch.',
    roles: ['Lawyer', 'Manager', 'Artiste', 'Producer', 'Label'],
    sections: [
      {
        heading: 'Producer deals',
        points: [
          'A producer is usually paid a fee, plus points (a share of master royalties) and a share of the publishing if they co-wrote the music.',
          'Beat leases set limits on streams, sales and use; an exclusive sells the beat to one artist.',
        ],
      },
      {
        heading: 'Distribution, label and 360 deals',
        points: [
          'Distribution: you keep the master and pay a fee or a cut. You do your own marketing.',
          'Label deal: the label pays for recording and marketing, owns or controls the master, and recoups costs from your share before you see royalties.',
          '360 deal: the label also takes a share of touring, merch and brand money. Read what it covers and for how long.',
        ],
      },
      {
        heading: 'Publishing deals',
        points: [
          'Admin deal: the admin collects for a fee (often 10% to 20%) and you keep ownership.',
          'Co-publishing: you give up part of the publisher share, usually for an advance.',
          'Full publishing: the publisher owns the publisher share. Rare and rarely good for independents.',
        ],
      },
      {
        heading: 'Watch for',
        points: [
          '"In perpetuity" or "for the life of copyright", options the label alone can pick up, cross-collateralisation, and ownership of your name and likeness.',
          'No audit right, no accounting dates, or no way out if they don\'t release your music.',
          'Have a music lawyer read anything that takes ownership or runs longer than a year. Fyba OS\'s contract check (Songs → Contract check) flags the usual traps first.',
        ],
      },
    ],
    asks: ['What does recoupment mean?', 'Is a 360 deal ever worth it?', 'What should a producer agreement include?'],
  },
  {
    id: 'pitching',
    title: 'Playlist pitching',
    summary: 'Editorial, curators and DJs, and what never to pay for.',
    roles: ['Artiste', 'Label', 'Manager', 'Publicist'],
    sections: [
      {
        heading: 'Editorial',
        points: [
          'Spotify: pitch one unreleased song in Spotify for Artists at least 7 days before release. Even if editors pass, it reaches your followers\' Release Radar.',
          'Apple Music, Amazon Music, Deezer and TIDAL: pitched by your distributor. Send them the same story early, with the release four weeks out.',
          'A good pitch: genre and sub-genre, mood, where it\'s from, what\'s moving it (a dance, a DJ, a market), and your plans for the release.',
        ],
      },
      {
        heading: 'Curators and DJs',
        points: [
          'Pitch independent curators whose lists fit the song, one at a time and personally.',
          'Send DJs and selectors a tracked download with the clean and dirty versions and the instrumental.',
          'Dancehall breaks in the dance and on sound systems first. Dubplates and DJ support still move songs.',
        ],
      },
      {
        heading: 'Never',
        points: [
          'Never pay for guaranteed streams or bot playlists. Spotify removes artificial streams, can withhold royalties and fine distributors, and can take songs down.',
          'Fan-powered streaming is fine: real fans playing and sharing because they want to.',
        ],
      },
    ],
    asks: ['Write my Spotify pitch', 'How do I find dancehall curators?', 'Is SubmitHub worth it?'],
  },
  {
    id: 'viral',
    title: 'Content that travels',
    summary: 'Hooks, formats and posting times by market.',
    roles: ['Social media manager', 'Artiste', 'Videographer', 'Designer'],
    sections: [
      {
        heading: 'The first two seconds',
        points: [
          'Open on the hook or a moment people react to. No intros, logos or slow fades.',
          'One idea per clip. Text on screen says why to keep watching.',
          'Use the official sound so every use counts towards the song.',
        ],
      },
      {
        heading: 'Formats that work for dancehall and reggae',
        points: [
          'Dance or challenge clips built on the hook, with a simple move anyone can copy.',
          'POV and relatable memes built on a line from the song.',
          'Studio clips: the riddim being built, the voicing, the reaction when the beat drops.',
          'Crowd and sound-system clips from shows and the dance.',
        ],
      },
      {
        heading: 'Posting',
        points: [
          'Post daily while a song is fresh. Volume finds the clip that works; then make more of that one.',
          'Post when each market is awake: evenings local time. 7 PM in London is early afternoon in Kingston and New York, and the middle of the night in Japan.',
          'Ask creators and fan pages to use the sound. Their reach beats your own page early on.',
        ],
      },
    ],
    asks: ['Give me 5 hooks for my next single', 'When should I post for the UK and Japan?', 'How do I start a dance challenge?'],
  },
  {
    id: 'team',
    title: 'Who does what',
    summary: 'The people around a music career, and what they usually take.',
    roles: ['Manager', 'Booking agent', 'Publicist', 'Lawyer', 'Artiste'],
    sections: [
      {
        heading: 'The team',
        points: [
          'Manager: runs the career day to day and builds the plan. Usually 15% to 20% of earnings.',
          'Booking agent: gets shows and negotiates fees. Usually 10% to 15% of show fees.',
          'Music lawyer: reads and negotiates deals. Hourly, a flat fee, or sometimes 5% of the deal.',
          'Publicist or PR: gets press, radio and features. Usually a monthly fee for a campaign.',
          'Social media manager: plans and posts content and answers fans. Monthly fee.',
          'Videographer and graphic designer: visuals and artwork, paid per job. Credit them, and agree in writing who owns the files.',
        ],
      },
      {
        heading: 'When to add each',
        points: [
          'Start with a lawyer for your first real contract and a split sheet for every song.',
          'Add a manager when you can\'t keep up with the work yourself.',
          'Add a booking agent once promoters are asking for you.',
        ],
      },
    ],
    asks: ['What should a management contract say?', 'How do I find a booking agent?', 'What goes in an EPK?'],
  },
  {
    id: 'record-deals',
    title: 'Record and producer deals',
    summary: 'Advances, royalty rates, recoupment and what a producer gets.',
    roles: ['Artiste', 'Producer', 'Lawyer', 'Label', 'Manager'],
    book: { title: 'All You Need to Know About the Music Business', author: 'Donald Passman', edition: '11th edition' },
    sections: [
      {
        heading: 'How the money works',
        points: [
          'An advance is a prepayment of your future royalties, not a gift. You keep it if the record flops, but you see no royalties until it is earned back.',
          'Recoupment: the label takes back the advance and the costs the contract calls recoupable (recording, often half of videos and tour support) from your royalty share only, not from its own.',
          'Royalty rates are a percentage of what the label receives. Read what they are a percentage of, and which deductions come off first.',
          'Cross-collateralisation lets the label recoup one album\'s costs from another album\'s royalties, or from other income. Limit it where you can.',
        ],
      },
      {
        heading: 'Producers',
        points: [
          'A producer usually gets a fee, which is an advance against points: a royalty on the master, paid once the record recoups recording costs at the producer\'s rate.',
          'Ask for producer royalties to be paid from record one once recouped, and for SoundExchange money through a letter of direction.',
          'If the producer co-wrote the music, that is a separate publishing share, written on the split sheet.',
        ],
      },
      {
        heading: 'Terms to negotiate',
        points: [
          'Term and options: how many records, and who decides whether the next one happens. Options that only the label can pick up favour the label.',
          'Ownership and reversion: whether the masters ever come back to you.',
          'Release commitment: what happens if they never put the record out.',
          'Audit rights and accounting dates, so you can check the statements.',
        ],
      },
    ],
    asks: ['How does recoupment work on a $10,000 advance?', 'How many points should a producer get?', 'What is a fair release commitment?'],
  },
  {
    id: 'management',
    title: 'Managing a career',
    summary: 'Management deals, career plans and managing yourself as an independent.',
    roles: ['Manager', 'Artiste', 'Producer'],
    book: { title: 'Artist Management for the Music Business', author: 'Paul Allen', edition: '6th edition' },
    sections: [
      {
        heading: 'The management deal',
        points: [
          'Commission is usually 15% to 20% of gross earnings. Write down what it is taken from (gross or net of show costs) and what is excluded, such as recording budgets.',
          'Term: often one to three years, with a way out if agreed targets are missed.',
          'Sunset clause: what the manager earns on deals made during the term after it ends, usually stepping down over a few years.',
          'Key-person clause if you signed for one particular manager at a company.',
        ],
      },
      {
        heading: 'A career plan',
        points: [
          'Pick one or two goals for the year (a market, a number of releases, a tour) and work backwards to monthly steps.',
          'Budget every release: recording, artwork, video, ads, PR. Know what you can afford to lose.',
          'Track what each release did against its plan, and adjust the next one.',
        ],
      },
      {
        heading: 'Managing yourself',
        points: [
          'Set office hours for the business side: email, registrations, invoices, posting plans.',
          'Keep one place for every contract, split sheet, invoice and code. Fyba OS is built for that.',
          'Bring in a manager when the work stops you making music, not before.',
        ],
      },
    ],
    asks: ['What should my management contract say?', 'Plan my next 12 months', 'How do I budget a single release?'],
  },
  {
    id: 'uk-business',
    title: 'Working in the UK',
    summary: 'UK deals, copyright and collecting there.',
    roles: ['Artiste', 'Producer', 'Songwriter', 'Lawyer'],
    book: { title: 'Music: The Business', author: 'Ann Harrison', edition: '9th edition' },
    sections: [
      {
        heading: 'Collecting in the UK',
        points: [
          'PRS for Music pays songwriters and publishers for performances, and MCPS (part of the same group) for mechanicals.',
          'PPL pays performers and master owners when recordings are played on UK radio, TV and in public.',
          'Your home society can collect UK money for you through its agreements, but direct membership or a good admin is often faster and catches more.',
        ],
      },
      {
        heading: 'Deals and copyright',
        points: [
          'UK copyright in a song lasts 70 years after the last writer dies; in a recording, 70 years from release.',
          'Moral rights (to be credited, and to object to harmful treatment) exist in the UK and can be waived in contracts. Read for that waiver.',
          'UK deals are governed by English law unless they say otherwise. Have a UK music lawyer read a UK deal.',
        ],
      },
      {
        heading: 'Playing the UK',
        points: [
          'Performers from outside the UK need the right visa or permit route for paid shows. The promoter usually helps with the paperwork.',
          'Reggae and dancehall have a deep UK scene: sound systems, pirate and community radio, and carnival season are all real routes in.',
        ],
      },
    ],
    asks: ['How do I join PPL from Jamaica?', 'Do I need a visa to perform in London?', 'How long does UK copyright last?'],
  },
  {
    id: 'licensing',
    title: 'Licensing your music',
    summary: 'Sync, mechanical, master and sample licences.',
    roles: ['Producer', 'Songwriter', 'Label', 'Lawyer'],
    book: { title: 'Kohn on Music Licensing', author: 'Al and Bob Kohn', edition: '5th edition' },
    sections: [
      {
        heading: 'The kinds of licence',
        points: [
          'Sync licence: permission from the song\'s owners to put it with pictures (film, TV, ads, games).',
          'Master use licence: permission from the recording\'s owner for the same use. A sync placement needs both.',
          'Mechanical licence: permission to reproduce the song (records, downloads, streams). In the US, covers can use the compulsory licence at the statutory rate.',
          'Sample licence: permission from both the master owner and the song\'s owners for the part you used.',
        ],
      },
      {
        heading: 'Pricing a sync',
        points: [
          'Price depends on the use (background or featured), length, media, territory, term and how big the project is.',
          'Quote the song side and the master side separately; often they are the same fee ("most favoured nations").',
          'Keep instrumentals and clean versions ready. Music supervisors move fast.',
        ],
      },
      {
        heading: 'Your beats',
        points: [
          'A lease is a non-exclusive licence with limits on streams, sales and use. An exclusive gives one artist sole use from then on.',
          'Leases sold before an exclusive usually stay valid. Say so in the exclusive.',
        ],
      },
    ],
    asks: ['How much should I charge for a sync on a TV show?', 'Do I need permission for a cover?', 'What goes in a beat lease?'],
  },
  {
    id: 'publishing-money',
    title: 'Publishing money',
    summary: 'Performance, mechanical and film and TV royalties for songwriters.',
    roles: ['Songwriter', 'Producer', 'Artiste'],
    book: { title: 'Music, Money and Success', author: 'Jeff and Todd Brabec', edition: '8th edition' },
    sections: [
      {
        heading: 'Writer share and publisher share',
        points: [
          'Performance royalties are split into a writer share and a publisher share. The PRO pays your writer share to you directly, always.',
          'If you have no publisher, set up your own publishing name with your PRO, or the publisher share can go unclaimed.',
          'Mechanicals have no writer share by default; they go to the publisher, who pays you your part.',
        ],
      },
      {
        heading: 'Where songs earn',
        points: [
          'Streaming earns both performance and mechanical royalties on the song.',
          'Radio and TV earn performance royalties, weighted by the size of the station or network and how the song is used.',
          'Film and TV earn a sync fee up front and performance royalties every time it airs, including abroad.',
        ],
      },
      {
        heading: 'Keep it clean',
        points: [
          'Register every song with the same titles, writers and shares everywhere. Mismatches are the main reason money goes missing.',
          'Check your statements for songs you know were played. Claim what is missing; most societies let you claim back a few years.',
        ],
      },
    ],
    asks: ['How do I set up my own publishing company?', 'What does a song earn on TV?', 'Why is my PRO statement so low?'],
  },
  {
    id: 'live',
    title: 'Shows and touring',
    summary: 'Booking deals, riders, tour budgets and settlement.',
    roles: ['Booking agent', 'Manager', 'Artiste'],
    book: { title: 'The Live Music Business', author: 'Andy Reynolds', edition: '3rd edition' },
    sections: [
      {
        heading: 'The offer',
        points: [
          'Common deals: a flat guarantee, a guarantee plus a percentage after costs, or a door deal.',
          'Ask for a deposit (often 50%) on signing, the balance before you go on stage, and flights and hotel paid by the promoter.',
          'Get the offer in writing: date, venue, set length, fee, deposit, what the promoter covers, cancellation terms.',
        ],
      },
      {
        heading: 'Riders and advancing',
        points: [
          'Technical rider: the sound, backline and stage you need. Hospitality rider: food, drinks, rooms and ground transport.',
          'Advance every show a week or two before: contact on the day, set time, load-in, soundcheck, hotel, pick-up.',
        ],
      },
      {
        heading: 'Tour budgets and settlement',
        points: [
          'Budget fees in, and costs out: travel, hotels, per diems, crew, visas, commission, tax withheld abroad.',
          'Settle each night or soon after: what was agreed, what was paid, what is owed. Fyba OS freezes a show\'s money once it is settled.',
        ],
      },
    ],
    asks: ['What should my deposit be?', 'Write a hospitality rider', 'Budget a 5-date UK tour'],
  },
]

export function guideById(id: string): Guide | undefined {
  return GUIDES.find((g) => g.id === id)
}

/** Plain text of every guide, for grounding the AI expert. */
export function guidesAsText(): string {
  return GUIDES.map(
    (g) =>
      `# ${g.title}${g.book ? ` (playbook on the subject of ${g.book.author}, ${g.book.title}, ${g.book.edition})` : ''}\n${g.summary}\n` +
      g.sections.map((s) => `## ${s.heading}\n${s.points.map((p) => `- ${p}`).join('\n')}`).join('\n'),
  ).join('\n\n')
}

/** Guides whose words best match a question, for the offline answer. */
export function searchGuides(question: string, limit = 3): { guide: Guide; section: GuideSection; score: number }[] {
  const words = question
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
  if (!words.length) return []
  const hits: { guide: Guide; section: GuideSection; score: number }[] = []
  for (const guide of GUIDES) {
    for (const section of guide.sections) {
      const title = guide.title.toLowerCase()
      const heading = section.heading.toLowerCase()
      const body = section.points.join(' ').toLowerCase()
      const score = words.reduce((n, w) => n + (title.includes(w) ? 3 : 0) + (heading.includes(w) ? 2 : 0) + (body.includes(w) ? 1 : 0), 0)
      if (score > 0) hits.push({ guide, section, score })
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit)
}

const STOP = new Set(['the', 'and', 'for', 'what', 'how', 'does', 'can', 'should', 'with', 'my', 'are', 'you', 'your', 'this', 'that', 'when', 'who', 'why', 'get', 'need', 'about', 'from', 'into', 'out', 'do', 'is', 'it'])

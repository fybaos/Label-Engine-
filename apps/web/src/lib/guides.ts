// Ask Fyba's written guides: the music business in plain words, for an
// independent reggae and dancehall producer, artiste and label working in
// every market, not just Jamaica. The same text grounds the AI answers.
//
// Written in our own words. Checked against the societies' own pages and the
// public CWR material that Royalti.io summarises in its Apache-2.0 skills
// (github.com/Royalti-io/royalti-skills). General guidance, not legal advice.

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
]

export function guideById(id: string): Guide | undefined {
  return GUIDES.find((g) => g.id === id)
}

/** Plain text of every guide, for grounding the AI expert. */
export function guidesAsText(): string {
  return GUIDES.map(
    (g) =>
      `# ${g.title}\n${g.summary}\n` +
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
      const text = `${guide.title} ${section.heading} ${section.points.join(' ')}`.toLowerCase()
      const score = words.reduce((n, w) => n + (text.includes(w) ? 1 : 0), 0)
      if (score > 0) hits.push({ guide, section, score })
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit)
}

const STOP = new Set(['the', 'and', 'for', 'what', 'how', 'does', 'can', 'should', 'with', 'my', 'are', 'you', 'your', 'this', 'that', 'when', 'who', 'why', 'get', 'need', 'about', 'from', 'into', 'out', 'do', 'is', 'it'])

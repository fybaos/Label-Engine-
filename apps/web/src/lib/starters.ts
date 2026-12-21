// Starter sets a brand-new label can add in one tap, so empty screens begin
// with real work. Each item is plain advice the label can edit or delete.

export interface StarterTask {
  title: string
  details: string
  priority: 'low' | 'normal' | 'high'
}

export const LABEL_SETUP_TASKS: readonly StarterTask[] = [
  { title: 'Join a performing rights society', details: 'Join as a writer, and as a publisher if you run one: JACAP in Jamaica, or ASCAP, BMI or PRS. This is how radio, club and streaming performance money reaches songwriters.', priority: 'high' },
  { title: 'Register the masters with SoundExchange', details: 'For US digital radio money on the recordings (internet and satellite radio). Featured artists and the rights owner each sign up.', priority: 'high' },
  { title: 'Collect your mechanical royalties', details: 'Sign up with The MLC (US) or a publishing administrator that collects mechanicals worldwide, so streams of the songs pay the writers too.', priority: 'high' },
  { title: 'Claim the artist profiles', details: 'Spotify for Artists, Apple Music for Artists, Amazon Music for Artists and a YouTube Official Artist Channel. Needed for pitching and for the numbers.', priority: 'normal' },
  { title: 'Register every song with its splits', details: 'Writers, shares and codes (ISRC, ISWC) for each song on Songs. Unregistered songs earn nothing from the societies.', priority: 'normal' },
  { title: 'Sign split sheets the day a song is made', details: 'Use split sheets on each song so everyone signs while the session is fresh.', priority: 'normal' },
  { title: 'Write the bio and one-sheet', details: 'Tools has an artist one-sheet and a press release to fill in.', priority: 'normal' },
  { title: 'Set up the smart link and fan list for the next release', details: 'On the release in Songs: a link page with pre-saves and a sign-up, so fans join your own list.', priority: 'normal' },
  { title: 'Back up stems and masters in two places', details: 'One copy in the cloud and one on a drive you keep. Name files with the song, version and date.', priority: 'low' },
]

export interface StarterMission {
  title: string
  details: string
  points: number
}

export const STARTER_MISSIONS: readonly StarterMission[] = [
  { title: 'Use the song in a TikTok or Reel', details: 'Post a video with the song as the sound. Send the link as proof.', points: 20 },
  { title: 'Share the smart link in your WhatsApp status', details: 'Post it to your status and send a screenshot.', points: 10 },
  { title: 'Request the song on radio', details: 'Call or message a station or DJ to request it. Tell us where.', points: 15 },
  { title: 'Get the song played at a session or party', details: 'Get a selector to play it and send a short clip of the crowd.', points: 30 },
]

// The public smart link page, drawn by the Cloudflare worker as plain HTML:
// no app code to download, so it opens fast on any phone. Pure functions,
// shared with the app (for addresses and previews) and unit-tested.
import { platformAction, platformLabel } from './platforms'

export interface SmartLinkLink {
  platform: string
  url: string
  label: string | null
}

export interface SmartLink {
  slug: string
  title: string
  version: string | null
  type: string
  release_date: string | null
  released: boolean
  artwork_path: string | null
  artwork_small_path: string | null
  note: string | null
  artist: string
  label: string
  links: SmartLinkLink[]
}

export type LinkRoute =
  | { kind: 'page'; slug: string }
  | { kind: 'go'; slug: string; platform: string }
  | { kind: 'join'; slug: string }

const SLUG = '([a-z0-9][a-z0-9-]{2,62})'
const PAGE = new RegExp(`^/l/${SLUG}/?$`, 'i')
const GO = new RegExp(`^/l/${SLUG}/go/([a-z_]{2,20})/?$`, 'i')
const JOIN = new RegExp(`^/l/${SLUG}/join/?$`, 'i')

export function parseLinkPath(pathname: string): LinkRoute | null {
  let m = PAGE.exec(pathname)
  if (m?.[1]) return { kind: 'page', slug: m[1].toLowerCase() }
  m = GO.exec(pathname)
  if (m?.[1] && m[2]) return { kind: 'go', slug: m[1].toLowerCase(), platform: m[2].toLowerCase() }
  m = JOIN.exec(pathname)
  if (m?.[1]) return { kind: 'join', slug: m[1].toLowerCase() }
  return null
}

/** "gyal-dem-sugar" from "Gyal Dem Sugar!" (accents dropped). */
export function slugify(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63)
    .replace(/-+$/g, '')
}

export function isValidSlug(slug: string): boolean {
  return /^[a-z0-9][a-z0-9-]{2,62}$/.test(slug)
}

export function smartLinkUrl(slug: string, origin: string): string {
  return `${origin.replace(/\/$/, '')}/l/${slug}`
}

const BOTS =
  /bot[\/-]|\bbot\b|crawler|spider|preview|facebookexternalhit|facebot|whatsapp|telegram|slack|discord|embedly|pinterest|skypeuripreview|vkshare|quora link|bitlybot|google-inspectiontool|headlesschrome|lighthouse/i

/** Link-preview fetchers and crawlers: they get the page, but don't count. */
export function isBot(userAgent: string | null | undefined): boolean {
  if (!userAgent) return true
  return BOTS.test(userAgent)
}

/** Reads or makes the anonymous visitor id used to count people once. */
export function visitorFrom(cookieHeader: string | null | undefined, makeId: () => string): { visitor: string; setCookie: string | null } {
  const match = /(?:^|;\s*)fv=([a-f0-9]{16,64})(?:;|$)/.exec(cookieHeader ?? '')
  if (match?.[1]) return { visitor: match[1], setCookie: null }
  const visitor = makeId()
  return { visitor, setCookie: `fv=${visitor}; Path=/l; Max-Age=31536000; SameSite=Lax; Secure; HttpOnly` }
}

/** "instagram.com" from a full referrer URL; nothing for our own pages. */
export function referrerHost(referrer: string | null | undefined, ownHost: string): string | null {
  if (!referrer) return null
  try {
    const host = new URL(referrer).hostname.replace(/^(www|m|l|lm)\./, '')
    return host && host !== ownHost ? host.slice(0, 200) : null
  } catch {
    return null
  }
}

const SAFE_PATH = /^[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,120}$/

/** Public URL of a file in the artwork bucket, or null for anything that isn't a plain path. */
export function artworkUrl(supabaseUrl: string, path: string | null | undefined): string | null {
  if (!path || !SAFE_PATH.test(path)) return null
  return `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/artwork/${path}`
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** "Friday 12 December", with the year when it isn't this year. Same text on every runtime. */
export function outDate(dateKey: string, today: Date): string {
  const [y, m, d] = dateKey.split('-').map(Number)
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1))
  const text = `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`
  return date.getUTCFullYear() === today.getUTCFullYear() ? text : `${text} ${date.getUTCFullYear()}`
}

function fullTitle(link: SmartLink): string {
  return link.version ? `${link.title} (${link.version})` : link.title
}

export function previewText(link: SmartLink, today: Date): { title: string; description: string } {
  const title = `${fullTitle(link)} by ${link.artist}`
  if (!link.released) {
    return {
      title,
      description: link.release_date ? `Out ${outDate(link.release_date, today)}. Get an email when it’s out.` : 'Coming soon. Get an email when it’s out.',
    }
  }
  const names = link.links.slice(0, 3).map((l) => platformLabel(l.platform, l.label))
  return {
    title,
    description: names.length ? `Listen on ${names.join(', ')}${link.links.length > 3 ? ' and more' : ''}.` : `Out now.`,
  }
}

const STYLE = `
:root{color-scheme:dark}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;min-height:100dvh;background:#0f0f11;color:#f6f5f3;font:16px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",sans-serif;-webkit-font-smoothing:antialiased}
.backdrop{position:fixed;inset:-60px;background:#1b1b1f center/cover no-repeat;filter:blur(48px) saturate(1.35) brightness(.42);transform:scale(1.2);z-index:-1}
main{max-width:430px;margin:0 auto;padding:28px 20px calc(36px + env(safe-area-inset-bottom))}
.art{display:block;width:100%;height:auto;aspect-ratio:1;object-fit:cover;border-radius:14px;background:#26262b;box-shadow:0 28px 70px rgba(0,0,0,.55)}
h1{font-size:30px;line-height:1.12;letter-spacing:-.015em;margin:24px 0 4px;font-weight:750}
.artist{margin:0;font-size:18px;color:rgba(255,255,255,.74)}
.when{margin:16px 0 0;font-size:17px;font-weight:650}
.note{margin:6px 0 0;color:rgba(255,255,255,.74)}
.links{list-style:none;margin:24px 0 0;padding:0;display:grid;gap:8px}
.links a{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:58px;padding:0 10px 0 18px;border-radius:12px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.13);color:inherit;text-decoration:none;font-weight:650}
.links a:hover{background:rgba(255,255,255,.15)}
.act{font-size:14px;font-weight:700;padding:8px 16px;border-radius:999px;background:#f6f5f3;color:#121214}
.join{margin-top:30px}
.join label{display:block;font-weight:650;margin-bottom:10px}
.row{display:flex;gap:8px}
input{flex:1;min-width:0;height:50px;padding:0 14px;border-radius:11px;border:1px solid rgba(255,255,255,.22);background:rgba(0,0,0,.35);color:inherit;font:inherit}
input::placeholder{color:rgba(255,255,255,.45)}
button{height:50px;padding:0 18px;border:0;border-radius:11px;background:#f6f5f3;color:#121214;font:inherit;font-weight:700;cursor:pointer}
.fine{margin:8px 0 0;font-size:13px;color:rgba(255,255,255,.6)}
.ok{margin:30px 0 0;padding:14px 16px;border-radius:12px;background:rgba(74,222,128,.14);border:1px solid rgba(74,222,128,.38)}
.err{margin:8px 0 0;font-size:14px;color:#fca5a5}
footer{margin-top:40px;text-align:center;font-size:13px;color:rgba(255,255,255,.5)}
a:focus-visible,button:focus-visible,input:focus-visible{outline:2px solid #fff;outline-offset:2px}
@media (prefers-reduced-motion:no-preference){.art{animation:rise .6s cubic-bezier(.2,.7,.2,1) both}@keyframes rise{from{opacity:0;transform:translateY(10px) scale(.985)}}}
`.trim()

export interface PageInput {
  link: SmartLink
  supabaseUrl: string
  pageUrl: string
  state?: 'joined' | 'error' | null
  today?: Date
}

export function renderSmartLinkPage({ link, supabaseUrl, pageUrl, state = null, today = new Date() }: PageInput): string {
  const e = escapeHtml
  const big = artworkUrl(supabaseUrl, link.artwork_path)
  const small = artworkUrl(supabaseUrl, link.artwork_small_path) ?? big
  const { title, description } = previewText(link, today)
  const base = `/l/${link.slug}`
  const links = link.links
    .map(
      (l) =>
        `<li><a href="${e(`${base}/go/${l.platform}`)}" rel="noopener"><span>${e(platformLabel(l.platform, l.label))}</span><span class="act">${link.released ? platformAction(l.platform) : 'Pre-save'}</span></a></li>`,
    )
    .join('')
  const prompt = link.released ? `Get new music from ${link.artist} by email` : 'Get an email the day it’s out'
  const join =
    state === 'joined'
      ? `<p class="ok" role="status">You’re on the list. ${link.released ? `We’ll email you when ${e(link.artist)} has new music.` : 'We’ll email you the day it’s out.'}</p>`
      : `<form class="join" method="post" action="${e(`${base}/join`)}">
<label for="email">${e(prompt)}</label>
<div class="row"><input id="email" name="email" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" required maxlength="254"><button type="submit">${link.released ? 'Sign up' : 'Notify me'}</button></div>
${state === 'error' ? '<p class="err" role="alert">That email address doesn’t look right. Check it and try again.</p>' : ''}
<p class="fine">Email me about new music from ${e(link.artist)}. I can unsubscribe at any time.</p>
</form>`

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${e(title)}</title>
<meta name="description" content="${e(description)}">
<meta property="og:type" content="${link.type === 'single' ? 'music.song' : 'music.album'}">
<meta property="og:title" content="${e(title)}">
<meta property="og:description" content="${e(description)}">
<meta property="og:url" content="${e(pageUrl)}">
${small ? `<meta property="og:image" content="${e(small)}">\n<meta property="og:image:alt" content="${e(`Artwork for ${fullTitle(link)}`)}">\n` : ''}<meta name="twitter:card" content="summary">
<meta name="theme-color" content="#0f0f11">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>${STYLE}</style>
</head>
<body>
<div class="backdrop"${big ? ` style="background-image:url(&quot;${e(big)}&quot;)"` : ''}></div>
<main>
${big ? `<img class="art" src="${e(big)}" alt="${e(`Artwork for ${fullTitle(link)}`)}" width="600" height="600">` : ''}
<h1>${e(fullTitle(link))}</h1>
<p class="artist">${e(link.artist)}</p>
${!link.released && link.release_date ? `<p class="when">Out ${e(outDate(link.release_date, today))}</p>` : ''}
${link.note ? `<p class="note">${e(link.note)}</p>` : ''}
${links ? `<ul class="links">${links}</ul>` : ''}
${join}
<footer>${e(link.label)}</footer>
</main>
</body>
</html>`
}

export function renderNotFound(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>This link isn’t live</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>This link isn’t live</h1>
<p class="note">It may not be out yet, or the address changed. Ask the artist for the latest link.</p>
</main>
</body>
</html>`
}

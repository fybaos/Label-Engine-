/** Lower-case, dash-separated short name for a label, e.g. "Fyba Records" -> "fyba-records". */
export function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63)
    .replace(/-+$/, '')
}

export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}$/

export function isValidSlug(slug: string): boolean {
  return SLUG_PATTERN.test(slug)
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
}

/** Turns database and network errors into something a person can act on. */
export function friendlyError(error: unknown): string {
  let message = ''
  if (typeof error === 'string') message = error
  else if (error && typeof error === 'object' && 'message' in error) {
    message = String((error as { message: unknown }).message ?? '')
  }
  const m = message.toLowerCase()
  if (!message) return 'That didn’t go through. Check your connection and try again.'
  if (m.includes('failed to fetch') || m.includes('networkerror') || m.includes('load failed')) {
    return 'Can’t reach the server. Check your connection and try again.'
  }
  if (m.includes('jwt expired') || m.includes('invalid jwt')) return 'Your session ran out. Sign in again.'
  if (m.includes('row-level security')) return 'You don’t have access to do that here.'
  if (m.includes('permission denied')) return 'Your role can’t make that change.'
  if (m.includes('time zone')) return 'That time zone isn’t recognised. Pick one from the list.'
  if (m.includes('violates check constraint')) return 'Something in the form isn’t in the right format.'
  if (m.includes('token has expired') || m.includes('otp')) return 'That code has expired or is wrong. Ask for a new one.'
  if (m.includes('rate limit')) return 'Too many tries. Wait a minute, then try again.'
  if (m.includes('duplicate key')) {
    if (m.includes('isrc')) return 'That ISRC is already on another recording.'
    if (m.includes('upc')) return 'That UPC is already on another release.'
    if (m.includes('iswc')) return 'That ISWC is already on another song.'
    if (m.includes('track_number')) return 'Another track already has that number.'
    if (m.includes('society')) return 'That society is already being tracked here.'
    if (m.includes('work_writers')) return 'That person is already listed with that role.'
    if (m.includes('credits')) return 'That person already has that credit.'
    if (m.includes('link_slug')) return 'That link address is taken. Try another.'
    if (m.includes('one_per_platform')) return 'That platform already has a link. Remove the old one first.'
    return 'That already exists.'
  }
  if (m.includes('violates foreign key constraint')) {
    return 'This is still used elsewhere in your catalog. Remove those links first.'
  }
  // Messages raised by our own database functions are already written for people.
  return message
}

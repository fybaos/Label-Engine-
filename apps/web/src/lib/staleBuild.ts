// After a deploy, a page opened earlier still asks for the old build's screen
// files, which no longer exist. The browser then gets a web page instead of
// code ("'text/html' is not a valid JavaScript MIME type" in Safari). The fix
// is to load the new build: reload once, and only once, so a real fault can't
// loop.

const STALE = [
  /is not a valid JavaScript MIME type/i,
  /Failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /Importing a module script failed/i,
  /Unable to preload CSS/i,
  /ChunkLoadError|Loading chunk [\w-]+ failed/i,
]

export function isStaleBuildError(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? '')
  return STALE.some((p) => p.test(message))
}

const KEY = 'fyba-os.reloaded-for-new-version'
const WINDOW_MS = 60_000

/** Reloads the page to pick up the new build, unless it already did so in the last minute. Returns whether it reloaded. */
export function reloadForNewVersion(now = Date.now(), storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeSession()): boolean {
  const last = Number(storage?.getItem(KEY) ?? 0)
  if (last && now - last < WINDOW_MS) return false
  storage?.setItem(KEY, String(now))
  window.location.reload()
  return true
}

function safeSession(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

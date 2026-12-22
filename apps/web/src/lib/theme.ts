// The app's look, kept on this device. Opens in Island Light. Two dark (Studio Night, Yard Glass)
// and two light (Daylight, Island Light). ?look=<id> in the address shows one
// without saving it.
export type Theme = 'night' | 'glass' | 'day' | 'island'

export const THEMES: { id: Theme; name: string; blurb: string; swatch: string; accent: string }[] = [
  { id: 'night', name: 'Studio Night', blurb: 'Near-black with warm amber', swatch: '#0b0b0c', accent: '#f5a524' },
  { id: 'glass', name: 'Yard Glass', blurb: 'Deep green glass with lime', swatch: '#06140f', accent: '#c6f432' },
  { id: 'day', name: 'Daylight', blurb: 'Warm paper white with amber', swatch: '#f7f4ee', accent: '#e8890c' },
  { id: 'island', name: 'Island Light', blurb: 'Fresh mint white with green', swatch: '#f1f8f4', accent: '#16a34a' },
]

export const DEFAULT_THEME: Theme = 'island'
// New key when the default moved to Island Light, so a dark look saved before
// that doesn't keep the app dark. Picking a look in Settings saves it here.
const KEY = 'fyba-os.look'

export function isTheme(value: unknown): value is Theme {
  return THEMES.some((t) => t.id === value)
}

export function readTheme(): Theme {
  try {
    const shown = new URLSearchParams(window.location.search).get('look')
    if (isTheme(shown)) return shown
    const saved = window.localStorage.getItem(KEY)
    return isTheme(saved) ? saved : DEFAULT_THEME
  } catch {
    return DEFAULT_THEME
  }
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme
  const colour = THEMES.find((t) => t.id === theme)?.swatch ?? '#f1f8f4'
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', colour))
}

export function saveTheme(theme: Theme): void {
  try {
    window.localStorage.setItem(KEY, theme)
  } catch {
    // Private browsing: the look still changes, it just won't be remembered.
  }
  applyTheme(theme)
}

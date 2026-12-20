// The app's look: Studio Night (default) or Yard Glass. Kept on this device.
export type Theme = 'night' | 'glass'

export const THEMES: { id: Theme; name: string; blurb: string; swatch: string; accent: string }[] = [
  { id: 'night', name: 'Studio Night', blurb: 'Near-black with warm amber', swatch: '#0b0b0c', accent: '#f5a524' },
  { id: 'glass', name: 'Yard Glass', blurb: 'Deep green glass with lime', swatch: '#06140f', accent: '#c6f432' },
]

const KEY = 'fyba-os.theme'

export function readTheme(): Theme {
  try {
    return window.localStorage.getItem(KEY) === 'glass' ? 'glass' : 'night'
  } catch {
    return 'night'
  }
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme
  const colour = THEMES.find((t) => t.id === theme)?.swatch ?? '#0b0b0c'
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

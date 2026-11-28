import { useEffect, useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'
const KEY = 'krf-theme'
const dark = matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set<() => void>()

function chosen(): Theme | null {
  const t = document.documentElement.dataset.theme
  return t === 'dark' || t === 'light' ? t : null
}

/** The theme on screen: the person's pick, else the phone's setting. */
export function currentTheme(): Theme {
  return chosen() ?? (dark.matches ? 'dark' : 'light')
}

function subscribe(cb: () => void) {
  listeners.add(cb)
  dark.addEventListener('change', cb)
  return () => {
    listeners.delete(cb)
    dark.removeEventListener('change', cb)
  }
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, currentTheme)
}

export function setTheme(t: Theme) {
  document.documentElement.dataset.theme = t
  try {
    localStorage.setItem(KEY, t)
  } catch {
    /* private mode: the choice lasts for this visit */
  }
  listeners.forEach((cb) => cb())
}

/** Keep the browser's address-bar colour in step with the theme. */
export function useThemeColor() {
  const theme = useTheme()
  useEffect(() => {
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--color-paper').trim()
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', bg))
  }, [theme])
}

import { useEffect, useSyncExternalStore } from 'react'
import { themeWave, themeWaveRuns } from '../lib/themeWave'

/** The reader's choice: follow the system, or one theme. */
export type ThemeMode = 'system' | 'light' | 'dark'

const STORAGE_KEY = 'textstack-theme'
/** Sent on `window` when the choice changes: every user of the hook on the page follows. */
const CHANGED = 'textstack:theme'

const systemDark = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches

/** The stored choice. No stored value (or no storage): the system's theme. */
function storedMode(): ThemeMode {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    return stored === 'dark' || stored === 'light' ? stored : 'system'
  } catch {
    return 'system'
  }
}

/** `mode:theme`, one string so the snapshot is stable. */
const snapshot = () => {
  const mode = storedMode()
  return `${mode}:${mode === 'system' ? (systemDark() ? 'dark' : 'light') : mode}`
}

function subscribe(changed: () => void) {
  const system = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null
  addEventListener(CHANGED, changed)
  addEventListener('storage', changed)
  system?.addEventListener('change', changed)
  return () => {
    removeEventListener(CHANGED, changed)
    removeEventListener('storage', changed)
    system?.removeEventListener('change', changed)
  }
}

/**
 * The app's theme. `mode` is the reader's choice (Auto follows the system, also when the system changes later);
 * `theme` is what shows. The choice is in localStorage, so every user of the hook, and every tab, shows the same.
 */
export function useDarkMode() {
  const [mode, theme] = useSyncExternalStore(subscribe, snapshot, () => 'system:light').split(':') as [ThemeMode, 'light' | 'dark']
  const isDark = theme === 'dark'

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark)
  }, [isDark])

  /** `from`: the button the reader tapped. A theme that changes spreads from it over the screen. */
  const setMode = (next: ThemeMode, from?: Element) => {
    const dark = next === 'system' ? systemDark() : next === 'dark'
    if (from && (dark !== isDark || themeWaveRuns())) themeWave(from, () => store(next, dark))
    else store(next, dark)
  }
  const store = (next: ThemeMode, dark: boolean) => {
    try {
      if (next === 'system') localStorage.removeItem(STORAGE_KEY)
      else localStorage.setItem(STORAGE_KEY, next)
    } catch { /* no storage: the system's theme stays */ }
    // At once, not with the next render: the picture of the new theme is taken now.
    document.documentElement.classList.toggle('dark', dark)
    dispatchEvent(new Event(CHANGED))
  }
  // The theme is read when the change runs: a second fast tap sees the result of the first one.
  const toggleTheme = (from?: Element) => {
    const change = () => {
      const dark = !snapshot().endsWith(':dark')
      store(dark ? 'dark' : 'light', dark)
    }
    if (from) themeWave(from, change)
    else change()
  }

  return { mode, theme, isDark, setMode, toggleTheme }
}

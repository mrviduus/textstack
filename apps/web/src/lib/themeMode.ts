/** The reader's choice: follow the system, or one theme. */
export type ThemeMode = 'system' | 'light' | 'dark'

export const THEME_KEY = 'textstack-theme'

export const systemDark = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches

/** The stored choice. No stored value (or no storage): the system's theme. */
export function storedMode(): ThemeMode {
  try {
    const stored = localStorage.getItem(THEME_KEY)
    return stored === 'dark' || stored === 'light' ? stored : 'system'
  } catch {
    return 'system'
  }
}

/** The theme that shows is dark. */
export const darkNow = (mode = storedMode()) => (mode === 'system' ? systemDark() : mode === 'dark')

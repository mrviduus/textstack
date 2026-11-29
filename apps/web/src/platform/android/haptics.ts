import type { Platform } from '..'

/** Milliseconds of vibration (a number, or on/off/on) for each kind of feedback. */
const PATTERN: Record<Parameters<Platform['haptic']>[0], number | number[]> = {
  light: 10,
  success: 20,
  error: [30, 60, 30],
}

/** A short vibration: the WebView's own call (the shell holds the VIBRATE permission). Never throws. */
export const haptic: Platform['haptic'] = (kind) => {
  try {
    navigator.vibrate?.(PATTERN[kind])
  } catch { /* no vibrator: nothing to feel */ }
}

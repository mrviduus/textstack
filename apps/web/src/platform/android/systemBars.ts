/**
 * The status and navigation bars follow the page. The WebView sits inside the bars, and the shell's window shows
 * behind them: it is painted in the page's background colour, and the bars' icons are light on a dark colour.
 * The colour is read from the page itself (`body`), so the app's theme (`html.dark`) and the reader's own themes
 * (`html[data-theme]`) need no call from a screen: a change of either attribute sends the new colour.
 */
import { registerPlugin } from '@capacitor/core'

const Shell = registerPlugin<{ setBarsBackground(rgb: { r: number; g: number; b: number }): Promise<void> }>('Shell')

/** `rgb(…)` or `rgba(…)` as numbers; null for anything else (a transparent body has no colour to send). */
export function readRgb(color: string): { r: number; g: number; b: number } | null {
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(color)
  if (!m || m[4] === '0') return null
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) }
}

/** A dark background (by its luma): the bars' icons must be light. */
export const isDark = ({ r, g, b }: { r: number; g: number; b: number }) => 0.299 * r + 0.587 * g + 0.114 * b < 128

let sent = ''
async function apply() {
  const color = getComputedStyle(document.body).backgroundColor
  const rgb = readRgb(color)
  if (!rgb || color === sent) return
  sent = color
  try {
    const { SystemBars, SystemBarsStyle } = await import('@capacitor/core')
    await Shell.setBarsBackground(rgb)
    // The style's name is the theme: Dark = a dark background with light icons.
    await SystemBars.setStyle({ style: isDark(rgb) ? SystemBarsStyle.Dark : SystemBarsStyle.Light })
  } catch (e) {
    sent = ''
    console.warn('[shell] system bars not set:', e)
  }
}

/** Once, at the app's start. */
export function startSystemBars() {
  // After the styles of the new theme apply.
  const soon = () => requestAnimationFrame(() => void apply())
  new MutationObserver(soon).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] })
  const ready = () => {
    soon()
    // The page's colour changes with a transition: the frame after the change still reads the old colour.
    document.body.addEventListener('transitionend', (e) => { if (e.target === document.body) void apply() })
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready)
  else ready()
}

/**
 * The status and navigation bars follow the page. The WebView sits inside the bars, and the shell's window shows
 * behind them: it is painted in the page's background colour, and the bars' icons are light on a dark colour.
 * The colour is read from the page itself (`body`), so the app's theme (`html.dark`) and the reader's own themes
 * (`html[data-theme]`) need no call from a screen: a change of either attribute sends the new colour.
 * The reader is the one page under the bars (`underBars`, reader/hooks/useUnderBars.ts): its page shading reaches the
 * screen's edges.
 */
import { Shell } from './shell'

/** `rgb(…)` or `rgba(…)` as numbers; null for anything else (a transparent body has no colour to send). */
export function readRgb(color: string): { r: number; g: number; b: number } | null {
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(color)
  if (!m || (m[4] !== undefined && Number(m[4]) === 0)) return null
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

/** The page is drawn under the bars (the reader) or inside them again. The answer: the bars' sizes. */
export const underBars = (under: boolean) => Shell.setUnderBars({ under })

/** The system text menu over book text: off while the reader is on the screen (#1854). Never throws. */
export function systemTextMenu(on: boolean) {
  void Shell.setSystemTextMenu({ on }).catch((e: unknown) => console.warn('[shell] system text menu not set:', e))
}

/** Android's Back leaves a swipe in this area to the page (the handle of the reader's side menu). Never throws. */
export function edgeHandle(area: { top: number; width: number; height: number } | null) {
  void Shell.setEdgeHandle(area ?? { top: 0, width: 0, height: 0 }).catch((e: unknown) => console.warn('[shell] edge handle not set:', e))
}

/** The status bar hides while a book is read. Never throws. */
export function statusBarHidden(hidden: boolean) {
  void import('@capacitor/core')
    .then(({ SystemBars, SystemBarType }) => SystemBars[hidden ? 'hide' : 'show']({ bar: SystemBarType.StatusBar }))
    .catch((e: unknown) => console.warn('[shell] status bar not changed:', e))
}

/** Once, at the app's start. */
export function startSystemBars() {
  // After the styles of the new theme apply.
  const soon = () => requestAnimationFrame(() => void apply())
  new MutationObserver(soon).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] })
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', soon)
  else soon()
}

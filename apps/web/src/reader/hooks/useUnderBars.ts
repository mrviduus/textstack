import { useEffect, useState } from 'react'
import { platform } from '../../platform'

export type BarInsets = { top: number; right: number; bottom: number; left: number }

/**
 * The reader in the Android app takes the whole screen: its page shading reaches the screen's edges, as in a
 * printed book. While mounted, the page is under the system bars, `html.under-bars` is set and `--bars-top` and
 * `--bars-bottom` hold the bars' sizes (styles/app-shell.css keeps the reader's own bars clear of them).
 * `hideStatusBar`: the reader's bars are hidden, so the status bar hides too. Null on the website and until the
 * shell answers; null also before Android 15, where the page stays inside the bars.
 */
export function useUnderBars(hideStatusBar: boolean): BarInsets | null {
  const [insets, setInsets] = useState<BarInsets | null>(null)
  useEffect(() => {
    const under = platform.underBars
    if (!under) return
    const root = document.documentElement
    let live = true
    const apply = () => void under(true).then((i) => {
      if (!live || !i.under) return
      root.classList.add('under-bars')
      root.style.setProperty('--bars-top', `${i.top}px`)
      root.style.setProperty('--bars-bottom', `${i.bottom}px`)
      const next = { top: i.top, right: i.right, bottom: i.bottom, left: i.left }
      setInsets((was) => (was && was.top === i.top && was.right === i.right && was.bottom === i.bottom && was.left === i.left ? was : next))
    }).catch((e: unknown) => console.warn('[shell] the page is not under the bars:', e))
    apply()
    // A turn of the screen moves the bars and the camera cutout.
    window.addEventListener('resize', apply)
    return () => {
      live = false
      window.removeEventListener('resize', apply)
      root.classList.remove('under-bars')
      root.style.removeProperty('--bars-top')
      root.style.removeProperty('--bars-bottom')
      void under(false).catch(() => {})
    }
  }, [])
  // Only under the bars: inside them, a bar that hides changes the page's size at each tap.
  const hide = hideStatusBar && insets !== null
  useEffect(() => {
    if (!platform.statusBarHidden || !hide) return
    platform.statusBarHidden(true)
    return () => platform.statusBarHidden?.(false)
  }, [hide])
  return insets
}

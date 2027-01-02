/**
 * The start of the Android app, before React: `vite.config.ts` writes this file, as one script, into the page's index.html.
 * It sets the theme (React set it later, so a dark app showed one light page) and shows the loading scene in the place of the
 * system's start icon. It calls nothing that the start waits for.
 */
import { darkNow } from '../lib/themeMode'
import { showScene, stopScene } from './scene'

/** A start that never ends shows what is under the scene. */
const GIVE_UP_MS = 15_000
/** The height of the status bar, kept for the next start. */
const BAR_KEY = 'textstack-status-bar'
/** The first start does not know that height: the mark waits for it, but not longer. */
const BAR_WAIT_MS = 150
/** The system's icon leaves after this time at the latest (MainActivity.java). */
const ICON_MAX_MS = 2000

declare const Capacitor: { nativePromise?(plugin: string, method: string, options: object): Promise<{ top: number; icon?: boolean }> } | undefined

document.documentElement.classList.toggle('dark', darkNow())

let first = false
let bar: string | null = null
try {
  // Nothing is stored yet: the first start after the install.
  first = localStorage.length === 0
  bar = localStorage.getItem(BAR_KEY)
} catch { /* no storage */ }

showScene({ splash: true, wholeTurn: first })
const scene = window.__loadingScene!
/**
 * The system's icon is in the middle of the whole screen, and the page starts under the status bar. Counted from the screen and
 * not from the page: Android changes the height of the page two times while it starts. A split screen has its own middle.
 */
const setPlace = (top: number) => {
  if (screen.height - innerHeight < 200) scene.el.style.setProperty('--scene-middle', `${screen.height / 2 - top}px`)
  scene.el.style.visibility = ''
}
if (bar !== null) setPlace(Number(bar))
else {
  scene.el.style.visibility = 'hidden'
  setTimeout(() => { scene.el.style.visibility = '' }, BAR_WAIT_MS)
}
// A book that took the scene has its own deadlines.
setTimeout(() => { if (window.__loadingScene === scene && !scene.book) stopScene() }, GIVE_UP_MS)

// `under: false` changes nothing and gives the sizes of the bars.
if (typeof Capacitor !== 'undefined' && Capacitor.nativePromise) {
  const call = Capacitor.nativePromise
  // Under the system's icon the scene stands still. When the icon leaves, the scene starts from its first frame.
  const held = scene.el.getAnimations?.({ subtree: true }) ?? []
  for (const a of held) a.pause()
  const go = () => {
    if (!held.length) return
    scene.since = performance.now()
    for (const a of held.splice(0)) a.play()
  }
  setTimeout(go, ICON_MAX_MS)
  call('Shell', 'setUnderBars', { under: false }).then(({ top, icon }) => {
    setPlace(top)
    try { localStorage.setItem(BAR_KEY, String(top)) } catch { /* no storage */ }
    // An older APK does not keep the icon, and it never answers this call.
    return icon ? call('Shell', 'sceneShown', {}) : undefined
  }).catch(() => {}).then(go)
}

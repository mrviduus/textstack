import { lazy, type ComponentType } from 'react'

/** A test seam: jsdom has no reload. */
export const reloadPage = { now: () => window.location.reload() }

let holds = 0
/** A reload would stop `work` (an upload, a delete of many books, the last save of the reader): there is none until it ends. */
export async function holdReload<T>(work: Promise<T> | T): Promise<T> {
  holds++
  try { return await work } finally { holds-- }
}

/**
 * True when a reload can bring the screen: the site answers, and it has another version than this tab (its page names
 * another entry script), or a load ahead failed. After the reload both are false, so there is no loop. With no network
 * there is no answer, and the tab stays.
 */
async function reloadHelps(): Promise<boolean> {
  const mine = document.querySelector('script[type="module"][src]')?.getAttribute('src')
  if (!mine) return false
  try {
    const response = await fetch(window.location.href, { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
    const page = response.ok ? await response.text() : ''
    // `id="root"`: our page, not the sign-in page of a public Wi-Fi.
    return page.includes('id="root"') && (preloadFailed || !page.includes(`"${mine}"`))
  } catch { return false }
}

const loads: (() => Promise<unknown>)[] = []
/** A load ahead failed: the browser can keep that failure until a reload. */
let preloadFailed = false
/** The files of all screens, before the reader asks for them: the first tap on a screen does not wait. A failure shows nothing. */
export const preloadPages = () => { for (const load of loads) load().catch(() => { preloadFailed = true }) }

/**
 * `lazy` for a screen. A deploy removes the files of old versions (swap-web-dist.sh), so a tab from before it can
 * ask for a screen that is gone. The address is already the new screen: a reload opens it in the new version.
 */
export function lazyPage(load: () => Promise<ComponentType>) {
  loads.push(load)
  return lazy(() => load().then(
    (Page) => ({ default: Page }),
    async (error: unknown) => {
      const address = window.location.href
      // The reader can go to another screen while the answer comes: no reload under them.
      if (!(await reloadHelps()) || holds > 0 || window.location.href !== address) throw error
      reloadPage.now()
      return new Promise<never>(() => {}) // nothing to show: the page goes away
    },
  ))
}

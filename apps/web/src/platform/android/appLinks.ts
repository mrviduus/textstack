/**
 * App links: an `https://textstack.app` link that Android gives to the app (the intent filter in
 * `apps/android` `AndroidManifest.xml`). Today that is the password reset link of the email. The app shows the
 * link's page, and Back goes to the page that was open before it.
 */

/** The email link is `/en/reset-password`; earlier emails had `/reset-password`. */
const RESET = /^\/(?:en\/)?reset-password\/?$/

/** The app's path for a link, or null when the app has no page for it. */
export function linkPath(url: string): string | null {
  try {
    const u = new URL(url)
    return u.origin === 'https://textstack.app' && RESET.test(u.pathname) ? `/en/reset-password${u.search}` : null
  } catch {
    return null
  }
}

function open(url: string) {
  const path = linkPath(url)
  if (!path || path === location.pathname + location.search) return
  // The router reads the new address on `popstate`. Before the first render nobody listens, and the router
  // starts on this address.
  history.pushState(null, '', path)
  dispatchEvent(new PopStateEvent('popstate'))
}

const LAUNCH_DONE = 'appLinks.launchDone'

/**
 * Listens for links, and opens the link that started the app. Never rejects.
 * The start link stays the same for the life of the WebView, so a page reload must not open it again: a mark in
 * sessionStorage. A start from Recents does not give the link again (`MainActivity.java`).
 */
export async function startAppLinks(): Promise<void> {
  try {
    const { App } = await import('@capacitor/app')
    void App.addListener('appUrlOpen', ({ url }) => open(url))
    const url = (await App.getLaunchUrl())?.url
    if (!url || sessionStorage.getItem(LAUNCH_DONE)) return
    sessionStorage.setItem(LAUNCH_DONE, '1')
    open(url)
  } catch (e) {
    console.warn('[shell] no app links:', e)
  }
}

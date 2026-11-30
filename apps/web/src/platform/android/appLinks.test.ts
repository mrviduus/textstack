import { beforeEach, describe, expect, it, vi } from 'vitest'

const app = vi.hoisted(() => ({ listener: null as null | ((e: { url: string }) => void), launchUrl: undefined as string | undefined }))
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: async (_: string, l: (e: { url: string }) => void) => { app.listener = l },
    getLaunchUrl: async () => (app.launchUrl ? { url: app.launchUrl } : undefined),
  },
}))

import { linkPath, startAppLinks } from './appLinks'

const here = () => location.pathname + location.search

describe('a link to textstack.app that Android gives to the app', () => {
  beforeEach(() => {
    app.launchUrl = undefined
    sessionStorage.clear()
    history.replaceState(null, '', '/en/library')
  })

  it('opens the password reset page for the email link, with its token', () => {
    expect(linkPath('https://textstack.app/en/reset-password?token=a%2Bb')).toBe('/en/reset-password?token=a%2Bb')
  })

  it('opens the same page for a link of an earlier email, which has no language', () => {
    expect(linkPath('https://textstack.app/reset-password?token=t')).toBe('/en/reset-password?token=t')
  })

  it('has no page for another site, another path or text that is not a link', () => {
    expect(linkPath('https://evil.example/en/reset-password?token=t')).toBeNull()
    expect(linkPath('https://textstack.app/en/library')).toBeNull()
    expect(linkPath('https://textstack.app/en/reset-password/../profile')).toBeNull()
    expect(linkPath('not a link')).toBeNull()
  })

  it('shows the page while the app is open, and tells the router', async () => {
    await startAppLinks()
    const popped = vi.fn()
    addEventListener('popstate', popped)
    app.listener!({ url: 'https://textstack.app/en/reset-password?token=t' })
    removeEventListener('popstate', popped)
    expect(here()).toBe('/en/reset-password?token=t')
    expect(popped).toHaveBeenCalledTimes(1)
  })

  it('starts on the page when the link started the app, and only once', async () => {
    app.launchUrl = 'https://textstack.app/en/reset-password?token=t'
    await startAppLinks()
    expect(here()).toBe('/en/reset-password?token=t')

    // The page loads again (the reader left the reset page first): the start link does not come back.
    history.replaceState(null, '', '/en/library')
    await startAppLinks()
    expect(here()).toBe('/en/library')
    // The mark does not hold the reset token.
    expect(JSON.stringify({ ...sessionStorage })).not.toContain('token')
  })

  it('leaves the page alone for a link it has no page for', async () => {
    await startAppLinks()
    app.listener!({ url: 'https://textstack.app/en/about' })
    expect(here()).toBe('/en/library')
  })
})

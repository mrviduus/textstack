import type { Page } from '@playwright/test'

// Play knows nothing of the e2e app (another package id, not in the store). So its answers come from here, in the place
// of the calls to ShellPlugin.java. The Java code itself is not in these scenarios.
type State = 'available' | 'downloading' | 'ready'
interface Shell { nativePromise(plugin: string, method: string, options?: unknown): Promise<unknown>; nativeCallback(plugin: string, method: string, options: { eventName?: string }, callback: (e: unknown) => void): unknown }
type Win = Window & { Capacitor: Shell; play: { state: State; tell: Set<(e: unknown) => void> } }

/** From now on Play offers a newer version. */
export async function playHasANewVersion(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as Win
    w.play = { state: 'available', tell: new Set() }
    const { nativePromise, nativeCallback } = w.Capacitor
    w.Capacitor.nativePromise = (plugin, method, options) => {
      if (plugin === 'Shell' && method === 'appUpdate') return Promise.resolve({ state: w.play.state, version: 999_999 })
      if (plugin === 'Shell' && method === 'startAppUpdate') return Promise.resolve()
      return nativePromise.call(w.Capacitor, plugin, method, options)
    }
    w.Capacitor.nativeCallback = (plugin, method, options, callback) => {
      if (plugin === 'Shell' && method === 'addListener' && options.eventName === 'appUpdate') w.play.tell.add(callback)
      return nativeCallback.call(w.Capacitor, plugin, method, options, callback)
    }
  })
}

/** The download goes on: the event of the plugin, and its next answer. */
export async function playSays(page: Page, state: State) {
  await page.evaluate((next) => {
    const { play } = window as unknown as Win
    play.state = next
    for (const tell of play.tell) tell({ state: next })
  }, state)
}

import type { Page } from '@playwright/test'
import { FILE } from './library'
import { expect } from './test'

/** How many animations run in the hero of the landing page. */
const running = (page: Page) => page.getByRole('region', { name: 'Beyond the last page.' })
  .evaluate((hero) => hero.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length)

export const expectSkyMoves = (page: Page) => expect.poll(() => running(page)).toBeGreaterThan(0)
export const expectSkyStill = (page: Page) => expect.poll(() => running(page)).toBe(0)

/** The button at the end of the page opens the file picker, and the guest picks the book file. */
export async function addBookAtTheEnd(page: Page) {
  const end = page.getByRole('region', { name: 'Books are the starting point.' })
  const picker = page.waitForEvent('filechooser')
  await end.getByRole('button', { name: 'Add a book' }).click()
  await (await picker).setFiles(FILE)
}

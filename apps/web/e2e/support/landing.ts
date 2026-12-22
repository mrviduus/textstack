import type { Page } from '@playwright/test'
import { expect } from './test'

/** How many animations run in the hero of the landing page. */
const running = (page: Page) => page.getByRole('region', { name: 'Beyond the last page.' })
  .evaluate((hero) => hero.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length)

export const expectSkyMoves = (page: Page) => expect.poll(() => running(page)).toBeGreaterThan(0)
export const expectSkyStill = (page: Page) => expect.poll(() => running(page)).toBe(0)

export const readerDemo = (page: Page) => page.getByLabel(/^An example on the reading screen/)
export const assistantDemo = (page: Page) => page.getByLabel(/^A one-minute demo/)
export const drawnPage = (page: Page) => page.getByRole('figure', { name: /^An example page on the reading screen/ })

/** The video files get no answer. The Chromium of the tests has no codec for them, and the page takes that for a failed video. */
export const holdVideoFiles = (page: Page) => page.route('**/*.mp4', () => {})

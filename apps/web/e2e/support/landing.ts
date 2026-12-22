import type { Page } from '@playwright/test'
import { expect } from './test'

/** How many animations run in the hero of the landing page. */
const running = (page: Page) => page.getByRole('region', { name: 'Beyond the last page.' })
  .evaluate((hero) => hero.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length)

export const expectSkyMoves = (page: Page) => expect.poll(() => running(page)).toBeGreaterThan(0)
export const expectSkyStill = (page: Page) => expect.poll(() => running(page)).toBe(0)

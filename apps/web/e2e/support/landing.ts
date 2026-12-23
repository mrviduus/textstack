import type { Page } from '@playwright/test'
import { FILE } from './library'
import { expect } from './test'

/** How many animations run in the hero of the landing page. */
const running = (page: Page) => page.getByRole('region', { name: 'Beyond the last page.' })
  .evaluate((hero) => hero.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length)

export const expectSkyMoves = (page: Page) => expect.poll(() => running(page)).toBeGreaterThan(0)
export const expectSkyStill = (page: Page) => expect.poll(() => running(page)).toBe(0)

/** Moves the pointer to a star of the constellation at the top right, and returns that point of the screen. */
export async function pointAtConstellation(page: Page) {
  const at = await page.locator('.sky__constellation circle').nth(6).evaluate((star) => {
    const box = star.getBoundingClientRect()
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  })
  await page.mouse.move(at.x, at.y, { steps: 5 })
  return at
}

/** The light over the sky: how strong it is, and the point of the screen where it is. */
const light = (page: Page) => page.locator('.sky__lit').evaluate((lit) => {
  const { e, f } = new DOMMatrix(getComputedStyle(document.querySelector('.sky__light')!).transform)
  const { x, y } = new DOMPoint(e, f).matrixTransform((lit as SVGGElement).getScreenCTM()!)
  return { opacity: Number(getComputedStyle(lit).opacity), x, y }
})

export const expectSkyDark = (page: Page) => expect.poll(async () => (await light(page)).opacity).toBe(0)

export async function expectSkyLitAt(page: Page, at: { x: number; y: number }) {
  await expect.poll(async () => (await light(page)).opacity).toBeGreaterThan(0.5)
  await expect.poll(async () => { const l = await light(page); return Math.hypot(l.x - at.x, l.y - at.y) }).toBeLessThan(2)
}

/** The button at the end of the page opens the file picker, and the guest picks the book file. */
export async function addBookAtTheEnd(page: Page) {
  const end = page.getByRole('region', { name: 'Books are the starting point.' })
  const picker = page.waitForEvent('filechooser')
  await end.getByRole('button', { name: 'Add a book' }).click()
  await (await picker).setFiles(FILE)
}

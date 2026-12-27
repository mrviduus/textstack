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

const map = (page: Page) => page.getByRole('region', { name: 'Every book opens a new direction.' })
/** A star of the constellation, by the name of its label. */
export const star = (page: Page, name: string) => map(page).getByRole('button', { name: new RegExp(`^${name} `) })

/** How far each star is from its place at rest, in the units of the drawing. The order is clockwise from Read. */
const moved = (page: Page) => map(page).locator('.home-map__dot').evaluateAll((dots) => dots.map((dot, i) => {
  const angle = (i * 60 - 90) * Math.PI / 180
  return Math.hypot(Number(dot.getAttribute('cx')) - 100 * Math.cos(angle), Number(dot.getAttribute('cy')) - 100 * Math.sin(angle))
}))
export const expectStarsMove = (page: Page) => expect.poll(async () => Math.max(...await moved(page))).toBeGreaterThan(1)
export const expectStarsAtRest = (page: Page) => expect.poll(async () => Math.max(...await moved(page))).toBeLessThan(0.1)

/** The visitor sees this description in the middle of the constellation, and no other. */
export async function expectDescription(page: Page, text: string | null) {
  await expect.poll(() => map(page).locator('.home-map__text').evaluateAll((all) =>
    all.filter((p) => getComputedStyle(p).opacity === '1').map((p) => p.textContent))).toEqual(text ? [text] : [])
}

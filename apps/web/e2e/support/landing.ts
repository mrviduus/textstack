import type { Page } from '@playwright/test'
import { expect } from './test'

/** The galaxy at the top of the landing page, its stars and its three levels. */
export const galaxy = (page: Page) => page.getByRole('region', { name: 'Explore the TextStack universe' })
const picture = (page: Page) => galaxy(page).locator('canvas').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
/** The picture is another one 300 ms later. */
const moves = async (page: Page) => {
  const before = await picture(page)
  await page.waitForTimeout(300)
  return before !== await picture(page)
}
export const expectGalaxyMoves = (page: Page) => expect.poll(() => moves(page)).toBe(true)
export const expectGalaxyStill = (page: Page) => expect.poll(() => moves(page)).toBe(false)

export const explore = (page: Page, name: string) => galaxy(page).getByRole('button', { name, exact: true }).click()
/** The level that is open: the title of the galaxy, and the step of the trail. */
export async function expectLevel(page: Page, level: 'Library' | 'Shelf' | 'Book', title: string) {
  await expect(galaxy(page).getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible()
  await expect(galaxy(page).locator('[aria-current=step]')).toHaveText(level)
}

/** The stars behind the page as a picture. */
const stars = (page: Page) => page.locator('.home-stars canvas')
export const starsPicture = (page: Page) => stars(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
/** How bright the brightest pixel near this point of the screen is, 0 to 255. */
export const starLight = (page: Page, at: { x: number; y: number }) => stars(page).evaluate((canvas: HTMLCanvasElement, at) => {
  const box = canvas.getBoundingClientRect()
  const scale = canvas.width / box.width
  const { data } = canvas.getContext('2d')!.getImageData((at.x - box.x - 60) * scale, (at.y - box.y - 60) * scale, 120 * scale, 120 * scale)
  return data.reduce((most, value, i) => (i % 4 === 3 ? Math.max(most, value) : most), 0)
}, at)

/** The phone with the journey of a reader, its stages and its buttons. */
export const demo = (page: Page) => page.getByRole('region', { name: 'Never lose your thread.' }).getByRole('group', { name: 'The journey of a reader' })
/** After a highlight, the bar and the card both have "Discuss": the card's button is the last. */
export const press = (page: Page, name: string) => demo(page).getByRole('button', { name }).last().click()
export const expectStage = (page: Page, name: string) => expect(demo(page).locator('[aria-current=step]')).toContainText(name)

/** The requests that the page sends after `start`. The visit counter of the whole site (Google Analytics) does not count. */
export function watchRequests(page: Page) {
  const seen: string[] = []
  return {
    seen,
    start: () => page.on('request', (r) => { if (['fetch', 'xhr', 'ping'].includes(r.resourceType()) && !new URL(r.url()).hostname.endsWith('google-analytics.com')) seen.push(r.url()) }),
  }
}

/** The texts of the phone that are hard to read (contrast under 4.5) or that its screen cuts. */
const unreadable = (page: Page) => page.locator('.home-demo__screen').evaluate((screen) => {
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
  /** The color of a list of layers, the last on top, as the browser draws it. */
  const paint = (layers: string[]) => {
    canvas.clearRect(0, 0, 1, 1)
    for (const layer of layers) { canvas.fillStyle = layer; canvas.fillRect(0, 0, 1, 1) }
    return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3)
  }
  const light = (rgb: number[]) => rgb.map((c) => c / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0)
  const frame = screen.getBoundingClientRect()
  return [...screen.querySelectorAll<HTMLElement>('*')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())).flatMap((e) => {
    const layers: string[] = []
    for (let at: HTMLElement | null = e; at; at = at.parentElement) layers.unshift(getComputedStyle(at).backgroundColor)
    const [a, b] = [light(paint(layers)), light(paint([...layers, getComputedStyle(e).color]))].sort((x, y) => y - x)
    const contrast = (a + 0.05) / (b + 0.05)
    const box = e.getBoundingClientRect()
    // The card shows one line of the passage, with "…" at the end, as the reading screen does.
    const cut = getComputedStyle(e).textOverflow !== 'ellipsis' && (box.left < frame.left || box.right > frame.right || box.top < frame.top || box.bottom > frame.bottom || e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline')
    return contrast < 4.5 || cut ? [`${e.textContent} (${contrast.toFixed(1)}${cut ? ', cut' : ''})`] : []
  })
})

/** At each width, from the first screen of the journey to the last: each text is readable, and nothing on the page moves. */
export async function expectDemoFits(page: Page, widths: number[]) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 800 })
    await expectJourneyFits(page)
  }
}

async function expectJourneyFits(page: Page) {
  await press(page, 'Replay')
  await page.evaluate(() => document.fonts.ready)
  /**
   * The part of the page wider than the screen, and the places of the phone, its buttons and the next section, from the
   * top of the section. Not from the top of the page: the header changes its height a moment after a new width.
   */
  const layout = () => page.evaluate(() => {
    const top = (e: string) => document.querySelector(e)!.getBoundingClientRect().top
    return [
      Math.max(0, document.documentElement.scrollWidth - innerWidth),
      ...['.home-demo__phone', '.home-demo__controls', '#home-steps-heading'].map((e) => Math.round(top(e) - top('.home-demo'))),
    ]
  })
  const start = await layout()
  expect(start[0]).toBe(0)
  const steps = ['Continue', 'He does not expect to win', 'Explain in context', 'Highlight yellow', 'Discuss with your assistant', 'Send', 'Yes, save it', 'Review the flashcard', 'Tap to flip', 'Knew']
  for (const name of steps) {
    expect(await unreadable(page)).toEqual([])
    await press(page, name)
    expect(await layout()).toEqual(start)
  }
  expect(await unreadable(page)).toEqual([])
}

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

/** The phone with the journey of a reader, its stages and its buttons. */
export const demo = (page: Page) => page.getByRole('region', { name: 'Never lose the thread.' }).getByRole('group', { name: 'The journey of a reader' })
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
      ...['.home-demo__phone', '.home-demo__controls', '#home-answers-heading'].map((e) => Math.round(top(e) - top('.home-demo'))),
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

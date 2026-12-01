import type { Frame, Page } from '@playwright/test'
import { expect, target } from './test'
import { BOOK } from './library'

/**
 * The book text is in section frames in a closed shadow root: no role or name reaches it. These helpers read the
 * frames directly. This is the one exception to "find a control by its role and name".
 */
const sectionFrames = (page: Page): Frame[] => page.frames().filter((f) => f.url().startsWith('blob:'))

/** The text of the sections that the reading screen has loaded. */
export async function bookText(page: Page): Promise<string> {
  const texts = await Promise.all(sectionFrames(page).map((f) => f.evaluate(() => document.body?.innerText ?? '').catch(() => '')))
  return texts.join('\n')
}

/** The first paragraph on the page that the reader sees: the reading position, in the reader's terms. */
export async function pageText(page: Page): Promise<string> {
  const width = await page.evaluate(() => innerWidth)
  for (const frame of sectionFrames(page)) {
    // A frame can detach while the screen loads a section: skip it.
    const box = await frame.frameElement().then((e) => e.boundingBox()).catch(() => null)
    if (!box) continue
    const text = await frame.evaluate(({ x, width }) => {
      for (const p of Array.from(document.querySelectorAll('p'))) {
        const onScreen = Array.from(p.getClientRects()).some((r) => r.width > 0 && r.left + x >= 0 && r.left + x < width)
        if (onScreen) return p.textContent ?? ''
      }
      return ''
    }, { x: box.x, width }).catch(() => '')
    if (text) return text
  }
  return ''
}

export async function expectBookOpen(page: Page) {
  await expect(page.getByText(BOOK.title, { exact: true }).first()).toBeVisible({ timeout: 30_000 })
  await expect.poll(() => bookText(page), { timeout: 30_000 }).toContain(BOOK.firstPage)
  await expect(page.getByRole('alert')).toHaveCount(0)
}

/** Turns one page and waits for the new page. */
export async function turnPage(page: Page) {
  let before = ''
  await expect.poll(async () => (before = await pageText(page)), { message: 'the page on screen' }).not.toBe('')
  // The phone has a button at the edge of the page. On the web the bars hide while the reader reads: the arrow key.
  if (target() === 'android') await page.getByRole('button', { name: 'Next page' }).click()
  else await page.keyboard.press('ArrowRight')
  // No text: the section frame is between two layouts. That is not a new page.
  await expect.poll(async () => { const now = await pageText(page); return now !== '' && now !== before }, { message: 'the next page' }).toBe(true)
}

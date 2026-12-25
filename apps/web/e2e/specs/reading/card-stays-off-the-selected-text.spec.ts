import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { fakeTranslation } from '../../support/fakes'
import { openNewBook } from '../../support/library'
import { expectBookOpen, longPressWord, lowWordOnScreen, moveFinger, selectedLines, selectedText } from '../../support/readingScreen'

// #2127: the card covered the text that the reader selects, and its handles. Android only: a real finger, the system's handles.
test.describe('Select text in a book', () => {
  test('Reader selects text low on the page, and the card never covers it', { tag: ['@story-4', '@android'] }, async ({ page, step }) => {
    const highlight = page.getByRole('button', { name: 'Highlight green' })
    const card = page.locator('.reader-card')
    const cardIsOffTheText = async () => {
      await expect(highlight).toBeVisible()
      const box = (await card.boundingBox())!
      const lines = await selectedLines(page)
      expect(lines.length, 'the selected lines').toBeGreaterThan(0)
      for (const l of lines) expect(l.bottom <= box.y || l.top >= box.y + box.height, 'the line is not under the card').toBe(true)
      return box
    }
    let before = ''
    await step('Given a reader with an account and a book open on the reading screen', async () => {
      await fakeTranslation(page)
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    await step('When the reader holds a finger on a word low on the page', async () => {
      await longPressWord(page, await lowWordOnScreen(page))
    })
    await step('Then the card is at the top, and the word is visible', async () => {
      const height = await page.evaluate(() => innerHeight)
      expect((await cardIsOffTheText()).y).toBeLessThan(height * 0.2)
      before = (await selectedText(page))!.text
    })
    await step('When the reader drags the end of the selection', async () => {
      // What the card does under the finger: each frame of the screen, while the drag runs outside the page.
      await page.evaluate(() => {
        const seen: { away: boolean; top: boolean }[] = ((window as never as { seen: unknown }).seen = [])
        const look = () => {
          const c = document.querySelector('.reader-card')
          if (c) seen.push({ away: c.classList.contains('reader-card--away'), top: c.classList.contains('reader-card--top') })
          requestAnimationFrame(look)
        }
        look()
      })
      const { handle } = (await selectedText(page))!
      await moveFinger(page, handle, { x: 90, y: 0 })
      await expect.poll(async () => (await selectedText(page))?.text.length ?? 0).toBeGreaterThan(before.length)
    })
    await step('Then the card was hidden while the selection changed, and it is back in the same place', async () => {
      await cardIsOffTheText()
      const seen = await page.evaluate(() => (window as never as { seen: { away: boolean; top: boolean }[] }).seen)
      expect(seen.some((s) => s.away), 'hidden during the drag').toBe(true)
      expect(seen.every((s) => s.top), 'always at the top').toBe(true)
    })
  })
})

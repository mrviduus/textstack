import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { openNewBook } from '../../support/library'
import { swipe } from '../../support/device'
import { expectBookOpen, highlightSelection, longPressWord, moveFinger, openHighlightsList, pageText, selectedText, wordOnScreen } from '../../support/readingScreen'

// #2040: the page moved away under a finger that selects text. Android only: a real finger, the system's handles.
test.describe('Select text in a book', () => {
  test('Reader selects text with a finger, the page stays in place, and the text is highlighted', { tag: ['@story-4', '@android'] }, async ({ page, step }) => {
    let firstPage = ''
    let selected = ''
    /** The page moves up to a second after the finger lifts: look for longer than that. */
    const pageStays = async () => {
      for (let i = 0; i < 4; i++) {
        await page.waitForTimeout(500)
        expect(await pageText(page), 'the page on screen').toBe(firstPage)
      }
    }
    await step('Given a reader with an account and a book open on the reading screen', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      firstPage = await pageText(page)
    })
    await step('When a finger moves a little on the text before the long press', async () => {
      await moveFinger(page, await wordOnScreen(page), { x: -22, y: 3 })
    })
    await step('Then the page stays in place', pageStays)
    await step('When the reader holds a finger on a word and drags the end of the selection to the edge of the screen', async () => {
      await longPressWord(page)
      await expect(page.getByRole('button', { name: 'Highlight green' })).toBeVisible()
      const word = (await selectedText(page))!
      const width = await page.evaluate(() => innerWidth)
      await moveFinger(page, word.handle, { x: width - 4 - word.handle.x, y: 4 })
      expect((await selectedText(page))!.text.length, 'the selection is longer').toBeGreaterThan(word.text.length)
    })
    await step('Then the page stays in place, with the longer selection', async () => {
      await pageStays()
      expect(await selectedText(page)).not.toBeNull()
    })
    await step('When the reader picks a colour', async () => {
      selected = (await selectedText(page))!.text
      await highlightSelection(page, 'green')
    })
    await step('Then the whole selected text is a highlight', async () => {
      const list = await openHighlightsList(page)
      const shown = (await list.innerText()).replace(/\s+/g, ' ')
      expect(shown).toContain(selected.replace(/\s+/g, ' ').trim().slice(0, 40))
      await page.getByRole('dialog', { name: 'Contents' }).getByRole('button', { name: 'Close' }).click()
    })
    await step('And a swipe still turns the page', async () => {
      const [w, h, scale] = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio])
      swipe(w * 0.8 * scale, h * 0.4 * scale, w * 0.3 * scale, h * 0.4 * scale)
      await expect.poll(() => pageText(page)).not.toBe(firstPage)
    })
  })
})

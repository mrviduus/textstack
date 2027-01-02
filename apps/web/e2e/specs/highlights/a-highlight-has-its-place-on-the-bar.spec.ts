import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { fakeTranslation } from '../../support/fakes'
import { openNewBook } from '../../support/library'
import { expectBookOpen, highlightEditor, highlightSelection, pageText, selectPassage, showReadingBars, turnPage } from '../../support/readingScreen'

// A wide screen: a phone keeps its new marks in the side menu (the-side-menu.spec.ts).
test.describe('The marks of a book on its progress bar', () => {
  test('Reader highlights a passage, and its dot on the progress bar leads back to it until the highlight is deleted', { tag: ['@story-4', '@web'] }, async ({ page, step }) => {
    const dots = page.getByTestId('mark-dot')
    let firstPage = ''
    await step('Given a reader with an account and a book open on the reading screen', async () => {
      await fakeTranslation(page)
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      firstPage = await pageText(page)
    })
    const passage = await step('When the reader marks a passage green', async () => {
      const at = await selectPassage(page)
      await highlightSelection(page, 'green')
      return at
    })
    await step('Then the progress bar shows one dot', async () => {
      await showReadingBars(page)
      await expect(dots).toHaveCount(1)
    })
    await step('When the reader reads some pages on and clicks the dot', async () => {
      for (let i = 0; i < 4; i++) await turnPage(page)
      await showReadingBars(page)
      // The slider lies over its dots and takes the press. Its click waits until the bar stops.
      const slider = page.getByTestId('v2-slider')
      const [bar, dot] = [(await slider.boundingBox())!, (await dots.boundingBox())!]
      await slider.click({ position: { x: dot.x + dot.width / 2 - bar.x, y: bar.height / 2 } })
    })
    await step('Then the page with the passage is on the screen again', async () => {
      await expect.poll(() => pageText(page)).toBe(firstPage)
    })
    await step('When the reader deletes the highlight', async () => {
      await page.mouse.click(passage.x, passage.y)
      await expect(highlightEditor(page)).toBeVisible()
      await page.getByRole('button', { name: 'Delete highlight' }).click()
    })
    await step('Then its dot is gone', async () => {
      await showReadingBars(page)
      await expect(dots).toHaveCount(0)
    })
  })
})

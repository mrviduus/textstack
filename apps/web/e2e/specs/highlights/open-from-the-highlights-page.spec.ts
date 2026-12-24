import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { openHighlights, openNewBook } from '../../support/library'
import { expectBookOpen, highlightSelection, paragraphsOnScreen, selectPassage, turnPageAndKeepThePosition } from '../../support/readingScreen'

// #2111: from the Highlights page back to the passage in the book.
test.describe('Highlight with a note', () => {
  test('Reader opens a highlight from the Highlights page and sees its passage in the book', { tag: ['@story-4'] }, async ({ page, step }) => {
    await step('Given a reader with an account and a book open on the reading screen', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    const { passage, first } = await step('And the reader highlighted a passage on the first page and then read on', async () => {
      const first = (await paragraphsOnScreen(page))[0]
      const passage = await selectPassage(page)
      await highlightSelection(page, 'green')
      await turnPageAndKeepThePosition(page)
      expect((await paragraphsOnScreen(page))[0]).not.toBe(first)
      return { passage, first }
    })
    await step('When the reader opens the highlight from the Highlights page', async () => {
      await openHighlights(page)
      await page.getByRole('link', { name: new RegExp(passage.word) }).first().click()
    })
    await step('Then the reading screen shows the page with the passage', async () => {
      await expect.poll(async () => (await paragraphsOnScreen(page))[0], { timeout: 30_000 }).toBe(first)
    })
  })
})

import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { openHighlights, openNewBook } from '../../support/library'
import { expectBookOpen, highlightSelection, selectPassage } from '../../support/readingScreen'
import { openTextStackAgain } from '../../support/test'

const NOTE = 'a note the reader did not save'

// The app goes to the background with a note still open, and Android stops it: the note is kept.
test.describe('Highlight with a note', () => {
  test('Reader writes a note, leaves the app before saving it, and finds the note after Android stops the app', { tag: ['@story-4', '@android'] }, async ({ page, step }) => {
    await step('Given a reader with an account and a book open on the reading screen', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    const passage = await step('And the reader marks a passage green', async () => {
      const passage = await selectPassage(page)
      await highlightSelection(page, 'green')
      return passage
    })
    await step('When the reader types a note on the highlight and does not save it', async () => {
      await page.mouse.click(passage.x, passage.y)
      await page.getByPlaceholder('Add a note...').fill(NOTE)
    })
    page = await step('And the reader leaves the app, and Android stops it', async () => openTextStackAgain(page))
    await step('When the reader opens the Highlights page', async () => {
      await openHighlights(page)
    })
    await step('Then the Highlights page shows the note', async () => {
      await expect(page.getByText(NOTE).first()).toBeVisible()
    })
  })
})

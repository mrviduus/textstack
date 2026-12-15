import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { openBookPage, openNewBook } from '../../support/library'
import { expectBookOpen, highlightSelection, selectPassage } from '../../support/readingScreen'

// #1913: the page of the book lists each highlight under the chapter it is in, and opens the reader at it.
test.describe('Highlight with a note', () => {
  test('Reader finds a highlight under its chapter on the page of the book and opens it', { tag: ['@story-4'] }, async ({ page, step }) => {
    const passage = await step('Given a reader who highlighted a word of the first chapter of a book', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      const passage = await selectPassage(page)
      await highlightSelection(page, 'green')
      return passage
    })
    await step('When the reader opens the page of the book from the library', async () => {
      await openBookPage(page)
    })
    const chapters = page.getByRole('region', { name: 'Chapters' })
    const pond = chapters.getByRole('listitem').filter({ hasText: 'The Pond' }).first()
    await step('Then the first chapter says that it has one highlight, and the other chapters have none', async () => {
      await expect(pond).toContainText('1 highlight')
      await expect(chapters.getByRole('listitem').filter({ hasText: 'The Woods' }).first()).not.toContainText('highlight')
    })
    await step('When the reader opens the first chapter and the highlight', async () => {
      await pond.getByText('The Pond', { exact: true }).click()
      await pond.getByRole('link', { name: passage.word }).click()
    })
    await step('Then the reading screen opens the book at the highlight', async () => {
      await expectBookOpen(page)
      // The link's highlight parameter goes once the book jumped there (ReaderPage).
      await expect(page).not.toHaveURL(/highlight=/)
    })
  })
})

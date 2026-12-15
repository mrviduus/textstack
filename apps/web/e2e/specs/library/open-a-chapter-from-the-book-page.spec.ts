import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { openBookPage, openNewBook } from '../../support/library'
import { expectBookOpen, showReadingBars } from '../../support/readingScreen'

// #1923: a chapter's title on the page of the book opens the reading screen at that chapter.
test.describe('Book page', () => {
  test('Reader opens a chapter from the page of the book', { tag: ['@story-1'] }, async ({ page, step }) => {
    await step('Given a reader who opened a book at its first chapter', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    await step('When the reader opens the page of the book and clicks the title of the second chapter', async () => {
      await openBookPage(page)
      await page.getByRole('region', { name: 'Chapters' }).getByRole('link', { name: 'The Woods', exact: true }).click()
    })
    await step('Then the reading screen opens the book at the second chapter', async () => {
      await showReadingBars(page)
      await expect(page.getByTestId('v2-status')).toContainText('The Woods', { timeout: 30_000 })
      // The link's chapter parameter goes once the book is there: a reload opens at the saved place.
      await expect(page).not.toHaveURL(/chapter=/)
    })
  })
})

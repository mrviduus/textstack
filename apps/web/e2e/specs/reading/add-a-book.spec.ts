import { test, expect } from '../../support/test'
import { addBook, backToLibrary, bookInLibrary, expectFirstRun, openBook } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'

test.describe('Add a book', () => {
  test('Guest adds a book and reads the first page', { tag: ['@story-1'] }, async ({ page, step }) => {
    await step('Given a guest who opens TextStack for the first time', async () => {
      await expectFirstRun(page)
    })
    await step('When the guest adds a book file', async () => {
      await addBook(page)
    })
    await step('And the guest opens the book', async () => {
      await openBook(page)
    })
    await step('Then the reading screen shows the first page of the book', async () => {
      await expectBookOpen(page)
    })
    await step('When the guest goes back to the library', async () => {
      await backToLibrary(page)
    })
    await step('Then the library shows the book', async () => {
      await expect(bookInLibrary(page)).toBeVisible()
    })
  })
})

import { test, expect } from '../../support/test'
import { backToLibrary, bookInLibrary, openBook } from '../../support/library'
import { addBookAtTheEnd } from '../../support/landing'
import { expectBookOpen } from '../../support/readingScreen'

// Web only: the Android app has no landing page.
test.describe('End of the landing page', () => {
  test('Guest reads the landing page to its end and adds a book there', { tag: ['@story-1', '@web'] }, async ({ page, step }) => {
    await step('Given a guest who reads the landing page', async () => {
      await expect(page.getByRole('heading', { name: 'Every book opens a new direction.' })).toBeVisible()
    })
    await step('When the guest comes to the end and adds a book file', async () => {
      await addBookAtTheEnd(page)
    })
    await step('Then the guest can read the book', async () => {
      await openBook(page)
      await expectBookOpen(page)
    })
    await step('And the library has the book', async () => {
      await backToLibrary(page)
      await expect(bookInLibrary(page)).toBeVisible()
    })
  })
})

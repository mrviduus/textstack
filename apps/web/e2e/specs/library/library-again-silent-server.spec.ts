import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { bookInLibrary, openBookPage, openLibrary, openNewBook } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'

// Web only: the Android app reads the database of the phone (library-silent-server.spec.ts).
test.describe('Library', () => {
  test('Reader comes back to the library and to the page of a book, and sees them before the server answers', { tag: ['@story-7', '@web'] }, async ({ page, step }) => {
    const chapter = 'The Woods'
    await step('Given a reader with an account who saw the library and the page of a book', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      await openBookPage(page)
      await expect(page.getByRole('link', { name: chapter, exact: true })).toBeVisible()
      await openLibrary(page)
      await expect(bookInLibrary(page)).toBeVisible()
    })
    await step('When the server stops to answer and the reader opens the page of the book', async () => {
      await page.route('**/me/v2/**', () => {})
      await bookInLibrary(page).click()
    })
    await step('Then the page shows the book and its chapters', async () => {
      await expect(page.getByRole('link', { name: /^(Start|Continue) Reading$/ })).toBeVisible({ timeout: 5000 })
      await expect(page.getByRole('link', { name: chapter, exact: true })).toBeVisible({ timeout: 5000 })
    })
    await step('And the library shows the book when the reader goes back', async () => {
      await openLibrary(page)
      await expect(bookInLibrary(page)).toBeVisible({ timeout: 5000 })
    })
  })
})

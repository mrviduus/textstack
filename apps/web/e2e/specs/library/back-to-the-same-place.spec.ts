import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { BOOK, BOOK_WITH_AFTERWORD, addBook, backToLibrary, bookInLibrary, openBook } from '../../support/library'

test.describe('Library', () => {
  test('Reader opens a book page from far down the library, goes back, and is at the same place', { tag: ['@story-1'] }, async ({ page, step }) => {
    const lastBook = bookInLibrary(page, BOOK.title).last()
    let before = 0
    await step('Given a long library, scrolled down to its last book', async () => {
      await signedInReader(page)
      await addBook(page)
      await openBook(page)
      await backToLibrary(page)
      await expect(bookInLibrary(page)).toBeVisible()
      await addBook(page, BOOK_WITH_AFTERWORD.file)
      await openBook(page, BOOK_WITH_AFTERWORD.title)
      await backToLibrary(page)
      // Two books stand in for many: each row is a screen tall, so the library scrolls on any screen.
      await page.addStyleTag({ content: 'article.library-list-item { min-height: 900px; }' })
      await lastBook.scrollIntoViewIfNeeded()
    })
    await step('When the reader opens the book page and goes back', async () => {
      // #2020: the place is read at the tap. A click can scroll the page first, to bring the row's middle into view.
      await page.evaluate(() => addEventListener('click', () => sessionStorage.setItem('e2e-at-tap', String(scrollY)), { capture: true, once: true }))
      await lastBook.click()
      await expect(page).toHaveURL(/library\/my\/[^/]+$/)
      before = Number(await page.evaluate(() => sessionStorage.getItem('e2e-at-tap')))
      expect(before).toBeGreaterThan(300)
      await page.goBack()
    })
    await step('Then the library is at the same place', async () => {
      await expect(lastBook).toBeVisible()
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before - 50)
    })
  })
})

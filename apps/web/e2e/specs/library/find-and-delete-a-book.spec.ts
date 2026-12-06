import { test, expect, openTextStackAgain } from '../../support/test'
import { signedInReader } from '../../support/account'
import { backToLibrary, bookInLibrary, chooseWholeLibrary, libraryFilter, openLibraryFilters, bookOption, expectEmptyLibrary, openLibrary, openNewBook, searchLibrary } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'

test.describe('Library', () => {
  test('Reader finds a book in the library, marks it finished and deletes it', { tag: ['@story-1'] }, async ({ page, step }) => {
    await step('Given a reader with an account and a book in the library', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      await backToLibrary(page)
      await expect(bookInLibrary(page)).toBeVisible()
    })
    await step('When the reader searches the library for words that no book has', async () => {
      await searchLibrary(page, 'no book has these words')
    })
    await step('Then the library shows no book', async () => {
      await expect(bookInLibrary(page)).toBeHidden()
    })
    await step('When the reader searches the library for the title of the book', async () => {
      await searchLibrary(page, 'E2E V2')
    })
    await step('Then the library shows the book', async () => {
      await expect(bookInLibrary(page)).toBeVisible()
    })
    await step('When the reader clears the search and opens the filters of the library', async () => {
      await searchLibrary(page, '')
      await openLibraryFilters(page)
    })
    await step('Then the filters show the whole library with its one book, and the reader chooses it', async () => {
      await expect(libraryFilter(page)).toContainText('Library')
      await expect(libraryFilter(page).locator('.library-sidebar-v3__count')).toHaveText('1')
      await chooseWholeLibrary(page)
    })
    await step('When the reader marks the book as finished', async () => {
      await bookOption(page, 'Mark as finished')
    })
    await step('Then the Finished tab of the library shows the book', async () => {
      await page.getByRole('tab', { name: /Finished/ }).click()
      await expect(bookInLibrary(page)).toBeVisible()
    })
    await step('When the reader deletes the book and confirms', async () => {
      await bookOption(page, 'Delete')
      await page.getByRole('dialog', { name: 'Delete this book?' }).getByRole('button', { name: 'Delete' }).click()
    })
    await step('Then the library has no book, also after the reader opens it again', async () => {
      await expectEmptyLibrary(page)
      page = await openTextStackAgain(page)
      await openLibrary(page)
      await expectEmptyLibrary(page)
    })
  })
})

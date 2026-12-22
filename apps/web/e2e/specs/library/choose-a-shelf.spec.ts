import { test, expect } from '../../support/test'
import { assistantPutsOnShelf, expectBookInAccount, signedInReader } from '../../support/account'
import { BOOK, BOOK_WITH_AFTERWORD, addBook, backToLibrary, bookInLibrary, expectShelfAfterSync, openBook, shelfButton } from '../../support/library'

test.describe('Library', () => {
  test('Reader chooses a shelf with a name of two words, then another shelf', { tag: ['@story-1'] }, async ({ page, step }) => {
    const searchField = page.getByRole('searchbox', { name: 'Search books' })
    const catalogRow = page.getByRole('button', { name: /Search Open Library/ })
    await step('Given a reader with two books: one on the shelf Software Engineering, one on the shelf Philosophy', async () => {
      const reader = await signedInReader(page)
      await addBook(page)
      await openBook(page)
      await backToLibrary(page)
      // The library is loaded with the first book: a loading library has the drop zone's file field for a moment.
      await expect(bookInLibrary(page)).toBeVisible()
      await addBook(page, BOOK_WITH_AFTERWORD.file)
      await openBook(page, BOOK_WITH_AFTERWORD.title)
      await backToLibrary(page)
      await expectBookInAccount(reader, BOOK.title)
      await expectBookInAccount(reader, BOOK_WITH_AFTERWORD.title)
      await assistantPutsOnShelf(reader, BOOK.title, 'Software Engineering')
      await assistantPutsOnShelf(reader, BOOK_WITH_AFTERWORD.title, 'Philosophy')
      await expectShelfAfterSync(page, 'Software Engineering')
    })
    await step('When the reader chooses the shelf Software Engineering', async () => {
      await shelfButton(page, 'Software Engineering').click()
    })
    await step('Then the library shows only its book, and no search of Open Library starts', async () => {
      await expect(bookInLibrary(page)).toBeVisible()
      await expect(bookInLibrary(page, BOOK_WITH_AFTERWORD.title)).toBeHidden()
      await expect(searchField).toHaveValue('')
      await expect(catalogRow).toBeHidden()
    })
    await step('When the reader chooses the shelf Philosophy', async () => {
      await shelfButton(page, 'Philosophy').click()
    })
    await step('Then the library shows only the Philosophy book, and the search field stays empty', async () => {
      await expect(bookInLibrary(page, BOOK_WITH_AFTERWORD.title)).toBeVisible()
      await expect(bookInLibrary(page)).toBeHidden()
      await expect(searchField).toHaveValue('')
      await expect(catalogRow).toBeHidden()
    })
  })
})

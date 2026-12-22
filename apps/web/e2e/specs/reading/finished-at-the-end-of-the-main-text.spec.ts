import { test, expect, target } from '../../support/test'
import { signedInReader } from '../../support/account'
import { BOOK_WITH_AFTERWORD, addBook, backToLibrary, bookInLibrary, openBook } from '../../support/library'
import { pageText, turnPage } from '../../support/readingScreen'

test.describe('Finished book', () => {
  test('Reader reads to the end of the last chapter, and the book is finished without its afterword and index', { tag: ['@story-1'] }, async ({ page, step }) => {
    test.fixme(target(page) === 'android' && !!process.env.CI, 'The Finished tab misses the book on the CI emulator (Android 15): #2038')
    await step('Given a reader with an account and a book whose last chapter is followed by an afterword and an index', async () => {
      await signedInReader(page)
      await addBook(page, BOOK_WITH_AFTERWORD.file)
    })
    await step('When the reader turns the pages of the book to the end of its last chapter', async () => {
      await openBook(page, BOOK_WITH_AFTERWORD.title)
      // The chapter is a few screens long; a turn past its end goes on into the afterword.
      await expect(async () => {
        await turnPage(page)
        await expect(page.getByText('You finished this book.')).toBeVisible({ timeout: 3000 })
      }).toPass({ timeout: 60_000 })
    })
    await step('Then the reading screen says that the reader finished the book, still in its last chapter', async () => {
      await expect(page.getByText('You finished this book.')).toBeVisible()
      expect(await pageText(page)).toContain('The Pond')
    })
    await step('And the Finished tab of the library shows the book', async () => {
      await backToLibrary(page)
      await page.getByRole('tab', { name: /Finished/ }).click()
      await expect(bookInLibrary(page, BOOK_WITH_AFTERWORD.title)).toBeVisible()
    })
  })
})

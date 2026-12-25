import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { fakeTranslation } from '../../support/fakes'
import { BOOK_WITH_AFTERWORD, addBook, backToLibrary, bookInLibrary, openBook, openBookPage, openNewBook } from '../../support/library'
import { closeWordPopup, expectBookOpen, openWordCard, saveFromCard, wordOnScreen } from '../../support/readingScreen'

// #2113: the Review tab of the book page reviews the words of this book only.
test.describe('Review', () => {
  test('Reader reviews the words of one book, and a word of another book does not show', { tag: ['@story-3'] }, async ({ page, step }) => {
    const word = await step('Given a reader who saved a word in a book', async () => {
      await fakeTranslation(page)
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      const word = await openWordCard(page)
      await saveFromCard(page)
      await closeWordPopup(page)
      return word
    })
    await step('And another word in a second book', async () => {
      await backToLibrary(page)
      await expect(bookInLibrary(page)).toBeVisible() // the library has loaded
      await addBook(page, BOOK_WITH_AFTERWORD.file)
      await openBook(page, BOOK_WITH_AFTERWORD.title)
      expect(await openWordCard(page, await wordOnScreen(page, 1))).not.toBe(word)
      await saveFromCard(page)
      await closeWordPopup(page)
      await backToLibrary(page)
    })
    await step('When the reader opens the Review tab on the page of the first book', async () => {
      await openBookPage(page)
      await page.getByRole('tab', { name: 'Review' }).click()
    })
    await step('Then the tab shows one saved word', async () => {
      await expect(page.getByRole('tabpanel').getByText('1 word', { exact: true })).toBeVisible()
    })
    await step('When the reader reviews the words', async () => {
      await page.getByRole('link', { name: 'Review words' }).click()
    })
    await step('Then the review has the word of this book only', async () => {
      await expect(page.getByText(word, { exact: true }).first()).toBeVisible()
      await expect(page.getByText('1 / 1')).toBeVisible()
    })
    await step('When the reader answers and the review ends', async () => {
      await page.getByRole('button', { name: 'Continue' }).click()
      await page.getByText('Tap to flip').click()
      await page.getByRole('button', { name: 'Knew' }).click()
      await page.getByRole('button', { name: 'Next' }).click()
      await page.getByRole('button', { name: 'Back to the book' }).click()
    })
    await step('Then the reader is on the Review tab of the book again', async () => {
      await expect(page.getByRole('tab', { name: 'Review' })).toHaveAttribute('aria-selected', 'true')
    })
  })
})

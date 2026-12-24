import { test, expect } from '../../support/test'
import { signedInReader, signInOnScreen } from '../../support/account'
import { addBook, backToLibrary, bookInLibrary, bookOption, expectEmptyLibrary, openBook, openLibrary, openNewBook } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'
import { goHome, launch } from '../../support/device'

// #2086: the same file added again is a new book. The phone has the file under the deleted one.
test.describe('Library', () => {
  test('Reader deletes a book on the website, adds the same file again, and the book opens on the phone', { tag: ['@story-1', '@android'] }, async ({ page, secondDevice, step }) => {
    const { reader, before } = await step('Given a reader with an account who read a book on the phone', async () => {
      const reader = await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      await backToLibrary(page)
      await expect(bookInLibrary(page)).toBeVisible()
      return { reader, before: await bookInLibrary(page).getAttribute('href') }
    })
    await step('And the reader deletes the book on the website', async () => {
      await signInOnScreen(secondDevice, reader)
      await openLibrary(secondDevice)
      await bookOption(secondDevice, 'Delete')
      await secondDevice.getByRole('dialog', { name: 'Delete this book?' }).getByRole('button', { name: 'Delete' }).click()
      await expectEmptyLibrary(secondDevice)
    })
    await step('And the reader adds the same file again on the website', async () => {
      await addBook(secondDevice)
      await expectBookOpen(secondDevice)
    })
    await step('When the reader leaves the app on the phone and comes back to it', async () => {
      await goHome()
      launch()
    })
    await step('Then the library of the phone shows the new book', async () => {
      await expect(bookInLibrary(page)).not.toHaveAttribute('href', before!, { timeout: 30_000 })
    })
    await step('And the book opens on the phone', async () => {
      await openBook(page)
      await expectBookOpen(page)
    })
  })
})

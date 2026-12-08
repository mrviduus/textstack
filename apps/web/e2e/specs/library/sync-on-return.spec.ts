import { test, expect } from '../../support/test'
import { signedInReader, signInOnScreen } from '../../support/account'
import { backToLibrary, bookInLibrary, bookOption, openLibrary, openNewBook } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'
import { goHome, launch } from '../../support/device'

// #1861: the phone syncs by itself. The reader comes back to the app, and the Library shows what changed elsewhere.
test.describe('Library', () => {
  test('Reader finishes a book on a second device, comes back to the app on the phone, and the phone shows it', { tag: ['@story-2', '@android'] }, async ({ page, secondDevice, step }) => {
    const reader = await step('Given a reader with an account and a book in the library of the phone', async () => {
      const reader = await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      await backToLibrary(page)
      await expect(bookInLibrary(page)).toBeVisible()
      return reader
    })
    await step('And the reader marks the book as finished on a second device', async () => {
      await signInOnScreen(secondDevice, reader)
      await openLibrary(secondDevice)
      await bookOption(secondDevice, 'Mark as finished')
      await secondDevice.getByRole('tab', { name: /Finished/ }).click()
      await expect(bookInLibrary(secondDevice)).toBeVisible()
    })
    await step('When the reader leaves the app on the phone and comes back to it', async () => {
      await goHome()
      launch()
    })
    await step('Then the phone says that it synced just now, with no tap', async () => {
      await expect(page.getByText('Synced just now')).toBeVisible({ timeout: 30_000 })
    })
    await step('And the Finished tab of the phone shows the book', async () => {
      await page.getByRole('tab', { name: /Finished/ }).click()
      await expect(bookInLibrary(page)).toBeVisible()
    })
  })
})

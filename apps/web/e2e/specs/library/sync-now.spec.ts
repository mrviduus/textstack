import { test, expect } from '../../support/test'
import { signedInReader, signInOnScreen } from '../../support/account'
import { backToLibrary, bookInLibrary, bookOption, openLibrary, openNewBook } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'

// #1861: the reader asks for a sync, and the phone shows what changed on another device.
test.describe('Library', () => {
  test('Reader finishes a book on a second device, taps Sync now on the phone, and the phone shows it', { tag: ['@story-2', '@android'] }, async ({ page, secondDevice, step }) => {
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
    await step('When the reader taps Sync now in the library of the phone', async () => {
      await page.getByRole('button', { name: 'Sync now' }).click()
    })
    await step('Then the phone says that it synced just now', async () => {
      await expect(page.getByText('Synced just now')).toBeVisible({ timeout: 30_000 })
    })
    await step('And the Finished tab of the phone shows the book', async () => {
      await page.getByRole('tab', { name: /Finished/ }).click()
      await expect(bookInLibrary(page)).toBeVisible()
    })
  })
})

import { expect, openTextStackAgain, test } from '../../support/test'
import { signedInReader, signInOnScreen } from '../../support/account'
import { networkOff, networkOn } from '../../support/device'
import { addBook, backToLibrary, BOOK, BOOK_WITH_AFTERWORD, expectBookAfterSync, openBook, openNewBook } from '../../support/library'
import { expectBookOpen, expectReadingScreen } from '../../support/readingScreen'

// #2084: the phone knows every book of the library, also the ones that are not downloaded. Android only: a browser page
// cannot open again with no network.
const NEEDS_NETWORK = 'Needs the network'

test.describe('Library', () => {
  test('Reader opens the app with no network and sees which books need the network', { tag: ['@story-7', '@android'] }, async ({ page, secondDevice, step }) => {
    // Two devices and two sync passes.
    test.slow()
    await step('Given a reader with an account and a downloaded book on the phone', async () => {
      const reader = await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      await backToLibrary(page)
      await signInOnScreen(secondDevice, reader)
    })
    await step('And the reader added another book on a second device', async () => {
      await secondDevice.getByRole('link', { name: /(^| )Library$/ }).first().click()
      await addBook(secondDevice, BOOK_WITH_AFTERWORD.file)
      await expectReadingScreen(secondDevice)
      await expectBookAfterSync(page, true, BOOK_WITH_AFTERWORD.title)
      await expect(page.getByText('Synced just now')).toBeVisible({ timeout: 30_000 })
    })
    const again = await step('When the network goes away and the reader opens TextStack again', async () => {
      networkOff()
      return openTextStackAgain(page)
    })
    const row = (title: string) => again.getByRole('article').filter({ hasText: title })
    await step('Then the library shows both books, and says that the second one needs the network', async () => {
      await expect(row(BOOK_WITH_AFTERWORD.title).getByText(NEEDS_NETWORK)).toBeVisible()
      await expect(row(BOOK.title).first()).toBeVisible()
      await expect(row(BOOK.title).getByText(NEEDS_NETWORK)).toHaveCount(0)
    })
    await step('When the network comes back', async () => {
      networkOn()
    })
    await step('Then the second book does not need it any more, and the reader opens it', async () => {
      await expect(again.getByText(NEEDS_NETWORK)).toHaveCount(0, { timeout: 30_000 })
      await openBook(again, BOOK_WITH_AFTERWORD.title)
      await expectReadingScreen(again)
    })
  })
})

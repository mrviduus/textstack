import { expect, openTextStackAgain, test } from '../../support/test'
import { signedInReader } from '../../support/account'
import { serverSilent } from '../../support/device'
import { backToLibrary, bookInLibrary, openNewBook } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'

// #2084: the Library reads the database of the phone. Android only: the web app asks the server.
test.describe('Library', () => {
  test('Reader opens the app while the server does not answer and sees the books at once', { tag: ['@story-7', '@android'] }, async ({ page, step }) => {
    await step('Given a reader with an account and a book in the library', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      await backToLibrary(page)
      // The first sync ended: the phone has the whole list.
      await expect(page.getByText('Synced just now')).toBeVisible({ timeout: 30_000 })
    })
    const again = await step('When the server stops to answer and the reader opens TextStack again', async () => {
      await serverSilent()
      return openTextStackAgain(page)
    })
    await step('Then the library shows the book, and does not wait for the server', async () => {
      await expect(bookInLibrary(again)).toBeVisible({ timeout: 5000 })
    })
  })
})

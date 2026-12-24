import { expect, openTextStackAgain, test } from '../../support/test'
import { signedInReader } from '../../support/account'
import { serverSilent } from '../../support/device'
import { bookInLibrary, openBookPage, openLibrary, openNewBook } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'

// #2088: the page of a book reads the database of the phone. Android only: the web app asks the server.
test.describe('Book page', () => {
  test('Reader opens the page of a book while the server does not answer and sees it at once', { tag: ['@story-7', '@android'] }, async ({ page, step }) => {
    const chapter = 'The Woods'
    await step('Given a reader with an account who opened a book and saw its page', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      await openBookPage(page)
      await expect(page.getByRole('link', { name: chapter, exact: true })).toBeVisible()
      await openLibrary(page)
      // The first sync ended: the phone has the whole list.
      await expect(page.getByText('Synced just now')).toBeVisible({ timeout: 30_000 })
    })
    const again = await step('When the server stops to answer and the reader opens TextStack again', async () => {
      await serverSilent()
      return openTextStackAgain(page)
    })
    await step('And the reader opens the page of the book', async () => {
      await bookInLibrary(again).click()
    })
    await step('Then the page shows the book and its chapters, and does not wait for the server', async () => {
      await expect(again.getByRole('link', { name: /^(Start|Continue) Reading$/ })).toBeVisible({ timeout: 5000 })
      await expect(again.getByRole('link', { name: chapter, exact: true })).toBeVisible({ timeout: 5000 })
    })
  })
})

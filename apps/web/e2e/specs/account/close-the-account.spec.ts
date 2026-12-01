import { test, expect } from '../../support/test'
import { closeAccountOnScreen, expectSignInRefused, signedInReader, trySignIn } from '../../support/account'
import { backToLibrary, bookInLibrary, expectFirstRun, openNewBook } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'

test.describe('Close the account', () => {
  test('Reader closes the account and cannot sign in again', { tag: ['@story-6'] }, async ({ page, step }) => {
    const reader = await step('Given a reader with an account and a book in the library', async () => {
      const reader = await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      await backToLibrary(page)
      await expect(bookInLibrary(page)).toBeVisible()
      return reader
    })
    await step('When the reader closes the account and confirms with the word DELETE', async () => {
      await closeAccountOnScreen(page)
    })
    await step('Then TextStack shows the first screen of a new reader', async () => {
      await expectFirstRun(page)
    })
    await step('When the reader signs in with the same email and password', async () => {
      await trySignIn(page, reader)
    })
    await step('Then TextStack refuses the sign-in', async () => {
      await expectSignInRefused(page)
    })
  })
})

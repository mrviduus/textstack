import { test, expect } from '../../support/test'
import { accountReadingPositions, registeredReader, signInOnScreen } from '../../support/account'
import { networkOff, networkOn } from '../../support/device'
import { addBook, backToLibrary, openBook } from '../../support/library'
import { expectBookOpen, turnPage } from '../../support/readingScreen'

test.describe('Offline reading', () => {
  test('Reader reads a book offline, and the reading position reaches the account when the network returns', { tag: ['@story-7', '@android'] }, async ({ page, step }) => {
    const reader = await step('Given a reader with an account and a book on the device', async () => {
      const reader = await registeredReader()
      await signInOnScreen(page, reader)
      await addBook(page)
      await openBook(page)
      await expectBookOpen(page)
      await backToLibrary(page)
      return reader
    })
    const onTheAccount = await step('When the network goes away', async () => {
      networkOff()
      // The device is offline, so what the account holds cannot change until the network returns.
      return JSON.stringify(await accountReadingPositions(reader))
    })
    await step('And the reader opens the book', async () => {
      await openBook(page)
    })
    await step('Then the reading screen shows the book from the device', async () => {
      await expectBookOpen(page)
    })
    await step('When the reader turns two pages', async () => {
      await turnPage(page)
      await turnPage(page)
    })
    await step('When the network comes back', async () => {
      networkOn()
    })
    await step('Then the account has the reading position of the device', async () => {
      await expect.poll(async () => JSON.stringify(await accountReadingPositions(reader)), { timeout: 60_000 }).not.toBe(onTheAccount)
    })
  })
})

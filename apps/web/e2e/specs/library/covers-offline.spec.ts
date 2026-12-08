import { openTextStackAgain, test } from '../../support/test'
import { signedInReader } from '../../support/account'
import { networkOff } from '../../support/device'
import { addBook, backToLibrary, BOOK_WITH_COVER, expectCover } from '../../support/library'
import { expectReadingScreen } from '../../support/readingScreen'

// #1857: the app keeps the covers on the device, as Kindle does. Android only: a browser page cannot open again
// with no network.
test.describe('Covers', () => {
  test('Reader opens the app with no network and sees the covers of the library', { tag: ['@story-7', '@android'] }, async ({ page, step }) => {
    await step('Given a reader with an account and a book with a cover in the library', async () => {
      await signedInReader(page)
      await addBook(page, BOOK_WITH_COVER.file)
      // An added book opens on the reading screen.
      await expectReadingScreen(page)
      await backToLibrary(page)
      await expectCover(page, BOOK_WITH_COVER.title)
    })
    const again = await step('When the network goes away and the reader opens TextStack again', async () => {
      networkOff()
      return openTextStackAgain(page)
    })
    await step('Then the library shows the cover', async () => {
      await expectCover(again, BOOK_WITH_COVER.title)
    })
  })
})

import { test, expect } from '../../support/test'
import { expectBookInAccount, expectReadingPositionInAccount, makeFriends, signedInReader } from '../../support/account'
import { bookFilesOnDevice, networkOff, networkOn } from '../../support/device'
import { backToLibrary, BOOK, bookOption, expectBookAfterSync, openBook, openNewBook } from '../../support/library'
import { expectBookOpen, turnPageAndKeepThePosition } from '../../support/readingScreen'

test.describe('Library', () => {
  test('Friend reads a book that a reader lets her read, also offline, until he takes it back', { tag: ['@story-12', '@android'] }, async ({ page, secondDevice, step }) => {
    // Android only: the web app has no offline reading. share-with-friend.spec.ts has Anya in the browser.
    // Two readers, and the sync passes that send the book, the reading position and the access.
    test.slow()
    const vasylPage = secondDevice
    const run = Math.random().toString(36).slice(2, 7)
    const whoCanRead = () => vasylPage.getByRole('dialog', { name: 'Who can read' })

    const vasyl = await step('Given Vasyl with an account on another device has the book, and read a page of it', async () => {
      const vasyl = await signedInReader(vasylPage, `Vasyl ${run}`)
      // The book opens once and closes: that is how the upload ends. A page turn gives a reading position.
      await openNewBook(vasylPage)
      await expectBookOpen(vasylPage)
      await turnPageAndKeepThePosition(vasylPage)
      await backToLibrary(vasylPage)
      await expectBookInAccount(vasyl, BOOK.title)
      await expectReadingPositionInAccount(vasyl)
      return vasyl
    })
    const anya = await step('And Anya with an account on this device is his friend', async () => {
      const anya = await signedInReader(page, `Anya ${run}`)
      // Setup, not the feature: story 11 makes friends on the screen.
      await makeFriends(anya, vasyl)
      return anya
    })
    await step('When Vasyl lets Anya read the book in Who can read', async () => {
      await bookOption(vasylPage, 'Who can read')
      const anyaBox = whoCanRead().getByRole('checkbox', { name: anya.name })
      await expect(anyaBox).not.toBeChecked()
      // The box changes when TextStack has kept the change, not before.
      await anyaBox.click()
      await expect(anyaBox).toBeChecked()
    })
    await step('Then the library of Anya shows the book, from Vasyl, after the next sync', async () => {
      await expectBookAfterSync(page, true)
      await expect(page.getByText(`From ${vasyl.name}`)).toBeVisible()
    })
    await step('When Anya opens the book once with the network on', async () => {
      // The first open brings the file of the book to the device.
      await openBook(page)
      await expectBookOpen(page)
    })
    await step('Then the reading screen shows where Vasyl is in the book', async () => {
      await expect(page.getByText(new RegExp(`^${vasyl.name} reads · \\d+%$`))).toBeVisible()
    })
    await step('When Anya goes back to the library, the network goes away, and she opens the book again', async () => {
      await backToLibrary(page)
      networkOff()
      await openBook(page)
    })
    await step('Then the reading screen shows the book from the device', async () => {
      await expectBookOpen(page)
      expect(bookFilesOnDevice()).toHaveLength(1)
    })
    await step('When Anya goes back to the library, the network comes back, and Vasyl takes the access back', async () => {
      await backToLibrary(page)
      networkOn()
      const anyaBox = whoCanRead().getByRole('checkbox', { name: anya.name })
      await anyaBox.click()
      await expect(anyaBox).not.toBeChecked()
    })
    await step('Then the book goes from the library of Anya after the next sync', async () => {
      await expectBookAfterSync(page, false)
    })
    await step('And the file of the book is not on this device any more', async () => {
      await expect.poll(bookFilesOnDevice).toEqual([])
    })
  })
})

import { openTextStackAgain, test } from '../../support/test'
import { networkOff } from '../../support/device'
import { expectBundleDownloaded, expectBundleOnProfile, publishNewBundle } from '../../support/bundle'
import { addBook, backToLibrary, openBook, openLibrary } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'

test.describe('Live updates', () => {
  test('A new bundle comes, and the reader reads offline', { tag: ['@story-13', '@android'] }, async ({ page, step }) => {
    await step('Given a guest with a book on the device', async () => {
      await addBook(page)
      await openBook(page)
      await expectBookOpen(page)
      await backToLibrary(page)
    })
    const id = await step('And TextStack has a new bundle of the app', async () => publishNewBundle())
    page = await step('When the guest opens TextStack again', async () => {
      const again = await openTextStackAgain(page)
      await expectBundleDownloaded(again, id)
      return again
    })
    await step('And the network goes away', async () => {
      networkOff()
    })
    page = await step('And the guest opens TextStack again', async () => openTextStackAgain(page))
    await step('Then the Profile tab shows the new bundle', async () => {
      await expectBundleOnProfile(page, id)
    })
    await step('When the guest opens the book', async () => {
      await openLibrary(page)
      await openBook(page)
    })
    await step('Then the reading screen shows the book from the device', async () => {
      await expectBookOpen(page)
    })
  })
})

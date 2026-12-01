import { test, expect } from '../../support/test'
import { signedInReader, signInOnScreen } from '../../support/account'
import { openBook, openNewBook } from '../../support/library'
import { comeBackToTheBook, expectBookOpen, pageText, paragraphsOnScreen, turnPage, turnPageAndKeepThePosition } from '../../support/readingScreen'

test.describe('Second device', () => {
  test('Reader signs in on a second device, continues from the saved reading position, and the first device offers the newer one', { tag: ['@story-2'] }, async ({ page, secondDevice, step }) => {
    // Two devices and three waits for a sync pass: the Android app sends a reading position about 10 s after the save.
    test.slow()
    const { reader, position } = await step('Given a reader with an account who read two pages on the first device', async () => {
      const reader = await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      await turnPage(page)
      await turnPageAndKeepThePosition(page)
      return { reader, position: await pageText(page) }
    })
    await step('When the reader signs in on a second device', async () => {
      await signInOnScreen(secondDevice, reader)
    })
    await step('And the reader opens the book on the second device', async () => {
      await secondDevice.getByRole('link', { name: /(^| )Library$/ }).first().click()
      await openBook(secondDevice)
    })
    await step('Then the second device shows the page that the reader left on the first device', async () => {
      await expect.poll(() => paragraphsOnScreen(secondDevice)).toContain(position)
    })
    const newer = await step('When the reader reads two more pages on the second device', async () => {
      await turnPage(secondDevice)
      await turnPageAndKeepThePosition(secondDevice)
      return pageText(secondDevice)
    })
    await step('And the reader comes back to the book on the first device', async () => {
      await comeBackToTheBook(page)
    })
    const offer = page.getByRole('status', { name: 'Newer reading place' })
    await step('Then the first device offers the newer reading position, and does not move by itself', async () => {
      await expect(offer).toBeVisible({ timeout: 60_000 })
      expect(await paragraphsOnScreen(page)).not.toContain(newer)
    })
    await step('When the reader goes to the newer reading position', async () => {
      await offer.getByRole('button', { name: 'Go to their place' }).click()
    })
    await step('Then the first device shows the page of the second device', async () => {
      await expect.poll(() => paragraphsOnScreen(page)).toContain(newer)
    })
  })
})

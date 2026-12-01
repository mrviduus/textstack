import { test, expect } from '../../support/test'
import { accountHasAReadingPosition, signedInReader, signInOnScreen } from '../../support/account'
import { openBook, openNewBook } from '../../support/library'
import { expectBookOpen, pageText, paragraphsOnScreen, turnPage } from '../../support/readingScreen'

test.describe('Second device', () => {
  test('Reader signs in on a second device and continues from the saved reading position', { tag: ['@story-2'] }, async ({ page, secondDevice, step }) => {
    const { reader, position } = await step('Given a reader with an account who read two pages on the first device', async () => {
      const reader = await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      await turnPage(page)
      await turnPage(page)
      const position = await pageText(page)
      await accountHasAReadingPosition(reader)
      return { reader, position }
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
  })
})

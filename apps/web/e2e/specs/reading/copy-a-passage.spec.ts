import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { openNewBook } from '../../support/library'
import { expectBookOpen, paragraphsOnScreen, selectPassage } from '../../support/readingScreen'

// #2109: Copy says what happened. The page stays where it was.
test.describe('Mark a passage', () => {
  test('Reader copies a passage, and the reading screen says that it is copied', { tag: ['@story-4'] }, async ({ page, step }) => {
    await step('Given a reader with an account and a book open on the reading screen', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    const before = await step('When the reader selects a passage and taps Copy', async () => {
      const before = await paragraphsOnScreen(page)
      await selectPassage(page)
      await page.getByRole('button', { name: 'Copy selected text', exact: true }).click()
      return before
    })
    await step('Then the reading screen says that the text is copied', async () => {
      await expect(page.getByText('Copied', { exact: true })).toBeVisible()
    })
    await step('And the page stays, with no card over it', async () => {
      await expect(page.getByRole('button', { name: 'Copy selected text', exact: true })).toHaveCount(0)
      expect(await paragraphsOnScreen(page)).toEqual(before)
    })
  })
})

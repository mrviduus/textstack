import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { openNewBook } from '../../support/library'
import { expectBookOpen, highlightSelection, selectPassage, showReadingBars } from '../../support/readingScreen'

// #1872: the reader sees if the phone has synced, in the reading screen too, and can sync at once with a tap.
test.describe('Library', () => {
  test('Reader highlights a passage on the phone, taps the sync status on the reading screen, and sees that it synced', { tag: ['@story-2', '@android'] }, async ({ page, step }) => {
    await step('Given a reader with an account and a book open on the reading screen of the phone', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    await step('And the reader highlights a passage', async () => {
      await selectPassage(page)
      await highlightSelection(page, 'green')
    })
    await step('When the reader shows the reading bars and taps the sync status', async () => {
      await showReadingBars(page)
      await page.getByRole('button', { name: /^(Synced|Syncing|Changes that wait|Not synced|Could not sync)/ }).click()
    })
    await step('Then the sync status says that the phone synced just now', async () => {
      await expect(page.getByRole('button', { name: 'Synced just now' })).toBeVisible({ timeout: 30_000 })
    })
  })
})

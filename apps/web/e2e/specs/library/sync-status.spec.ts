import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { backToLibrary, openNewBook } from '../../support/library'
import { expectBookOpen, highlightSelection, selectPassage, showReadingBars } from '../../support/readingScreen'

// #1872: the reader sees if the phone has synced, and can sync at once with a tap. The status is on the Library; the
// reading screen of the phone keeps a short bar (owner 2026-12-15): no sync status, no search.
const syncStatus = /^(Synced|Syncing|Changes that wait|Not synced|Could not sync)/

test.describe('Library', () => {
  test('Reader highlights a passage on the phone, taps the sync status in the library, and sees that it synced', { tag: ['@story-2', '@android'] }, async ({ page, step }) => {
    await step('Given a reader with an account and a book open on the reading screen of the phone', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    await step('And the reader highlights a passage', async () => {
      await selectPassage(page)
      await highlightSelection(page, 'green')
    })
    await step('Then the bar of the reading screen shows no sync status and no search', async () => {
      await showReadingBars(page)
      await expect(page.getByRole('button', { name: syncStatus })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Search', exact: true })).toHaveCount(0)
    })
    await step('When the reader goes back to the library and taps the sync status', async () => {
      await backToLibrary(page)
      // Its text is a status line inside the button (role `status`), so it is found by its text.
      await page.getByText(syncStatus).click()
    })
    await step('Then the sync status says that the phone synced just now', async () => {
      await expect(page.getByText('Synced just now')).toBeVisible({ timeout: 30_000 })
    })
  })
})

import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { openNewBook } from '../../support/library'
import { expectBookOpen, pageText } from '../../support/readingScreen'

// A wide screen: the page turns from two big arrows at the screen's edges; the bottom bar shows only the place.
test.describe('Reading', () => {
  test('Reader turns the pages with the arrows at the edges of the screen', { tag: ['@story-1', '@web'] }, async ({ page, step }) => {
    await step('Given a reader with a book open on a wide screen', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    const next = page.getByRole('button', { name: 'Next page' })
    const previous = page.getByRole('button', { name: 'Previous page' })
    await step('Then the bottom bar has no page or chapter buttons', async () => {
      await expect(page.locator('footer').getByRole('button')).toHaveCount(0)
    })
    const first = await pageText(page)
    await step('When the reader clicks the arrow at the right edge', async () => {
      await next.click()
    })
    await step('Then the next page shows', async () => {
      await expect.poll(() => pageText(page)).not.toBe(first)
    })
    await step('When the reader clicks the arrow at the left edge', async () => {
      await previous.click()
    })
    await step('Then the first page shows again', async () => {
      await expect.poll(() => pageText(page)).toBe(first)
    })
  })
})

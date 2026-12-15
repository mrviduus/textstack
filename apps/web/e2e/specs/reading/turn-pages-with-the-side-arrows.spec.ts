import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { openNewBook } from '../../support/library'
import { expectBookOpen, pageText, showReadingBars } from '../../support/readingScreen'

// A wide screen: the page turns from two big arrows at the screen's edges; the bottom bar shows the place and the
// chapters before and after (#1919).
test.describe('Reading', () => {
  test('Reader turns the pages with the arrows at the edges of the screen', { tag: ['@story-1', '@web'] }, async ({ page, step }) => {
    await step('Given a reader with a book open on a wide screen', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    const next = page.getByRole('button', { name: 'Next page' })
    const previous = page.getByRole('button', { name: 'Previous page' })
    const footer = page.locator('footer')
    await step('Then the bottom bar turns no pages, and names the next chapter', async () => {
      // #1930: the page turns are the arrows at the edges; the bar has the chapters, Back and Forward, and the place.
      await expect(footer.getByRole('button', { name: /^(Next|Previous) page$/ })).toHaveCount(0)
      await expect(footer.getByRole('button', { name: 'Next chapter: The Woods' })).toBeVisible()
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
    await step('When the reader shows the bars and clicks the next chapter in the bottom bar', async () => {
      // A turn with an arrow hid the bars.
      await showReadingBars(page)
      await footer.getByRole('button', { name: 'Next chapter: The Woods' }).click()
    })
    await step('Then the second chapter shows, and the bottom bar names the first chapter as the one before', async () => {
      await expect(page.getByTestId('v2-status')).toContainText('The Woods')
      await expect(footer.getByRole('button', { name: 'Previous chapter: The Pond' })).toBeVisible()
    })
  })
})

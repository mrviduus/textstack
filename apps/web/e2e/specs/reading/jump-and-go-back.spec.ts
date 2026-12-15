import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { openNewBook } from '../../support/library'
import { expectBookOpen, showReadingBars } from '../../support/readingScreen'

// #1930: a wide screen's bottom bar shows the page of the pages; a page typed there is a jump, and a notice offers the
// way back to the chapter it left.
test.describe('Reading', () => {
  test('Reader goes to a page typed in the bottom bar, then back to where they were', { tag: ['@story-1', '@web'] }, async ({ page, step }) => {
    await step('Given a reader with a book open at its first chapter on a wide screen', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    const status = page.getByTestId('v2-status')
    const last = await step('When the reader types the last page of the book in the bottom bar', async () => {
      await showReadingBars(page)
      await expect(status).toContainText('1 / ')
      const pages = Number(/\d+ \/ (\d+)/.exec((await status.textContent()) ?? '')?.[1])
      await page.getByTestId('v2-page').click()
      await page.getByRole('textbox', { name: 'Go to page' }).fill(String(pages))
      await page.getByRole('textbox', { name: 'Go to page' }).press('Enter')
      return pages
    })
    await step('Then the book is at the screen of that page, and a notice offers the way back to the first chapter', async () => {
      // A screen shows a few pages of the text: the bar names the first page on the screen.
      await expect.poll(async () => Number(/(\d+) \//.exec((await status.textContent()) ?? '')?.[1])).toBeGreaterThan(last - 4)
      await expect(page.getByRole('button', { name: 'Go back · The Pond' })).toBeVisible()
    })
    await step('When the reader takes the way back', async () => {
      await page.getByRole('button', { name: 'Go back · The Pond' }).click()
    })
    await step('Then the book is at the first chapter again, and Forward can return to the last page', async () => {
      await showReadingBars(page)
      await expect(status).toContainText('The Pond')
      await expect(page.getByRole('button', { name: 'Forward' })).toBeEnabled()
    })
  })
})

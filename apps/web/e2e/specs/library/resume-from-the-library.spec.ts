import { test, expect } from '../../support/test'
import { backToLibrary, openNewBook } from '../../support/library'
import { expectBookOpen, pageText, turnPage } from '../../support/readingScreen'

// #1952: the library shows the book the reader reads now first, with one tap back into the text.
test.describe('Library', () => {
  test('Reader continues the book they read now from the top of the library', { tag: ['@story-1'] }, async ({ page, step }) => {
    const position = await step('Given a reader who read a book to its third page', async () => {
      await openNewBook(page)
      await expectBookOpen(page)
      await turnPage(page)
      await turnPage(page)
      return pageText(page)
    })
    const resume = page.getByRole('region', { name: 'Continue reading' })
    await step('When the reader goes back to the library', async () => {
      await backToLibrary(page)
    })
    await step('Then the library shows the book first, under Continue reading', async () => {
      // The reading position reaches the library row after the save of the reading screen (a sync pass on Android).
      await expect(resume.getByText('E2E V2 sync')).toBeVisible({ timeout: 30_000 })
    })
    await step('When the reader taps Continue there', async () => {
      await resume.getByRole('link', { name: 'Continue' }).click()
    })
    await step('Then the reading screen shows the same reading position', async () => {
      await expectBookOpen(page)
      await expect.poll(() => pageText(page)).toBe(position)
    })
  })
})

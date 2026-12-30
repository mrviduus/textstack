import { test, expect } from '../../support/test'
import { addBook, expectFirstRun, openBook } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'

// Web only: the Android app has no landing page.
test.describe('Landing page', () => {
  test('Guest starts to read from the landing page', { tag: ['@story-1', '@web'] }, async ({ page, step }) => {
    await step('Given a guest on the landing page', async () => {
      await expectFirstRun(page)
    })
    await step('When the guest selects Start reading', async () => {
      await page.getByRole('link', { name: 'Start reading' }).first().click()
    })
    await step('Then TextStack shows the library', async () => {
      await expect(page).toHaveURL(/\/en\/library\/?$/)
    })
    await step('When the guest adds a book file', async () => {
      await addBook(page)
    })
    await step('Then the guest can read the book', async () => {
      await openBook(page)
      await expectBookOpen(page)
    })
  })
})

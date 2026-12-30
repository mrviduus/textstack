import { test, expect } from '../../support/test'
import { FILE, expectFirstRun } from '../../support/library'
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
    await step('Then the library offers to upload a book, with no account', async () => {
      await expect(page).toHaveURL(/\/en\/library\/?$/)
      // The words of the library only: the landing page says "Your first book needs no account." too, and it can still be
      // on the screen for a moment after the address changed.
      await expect(page.getByText('CBZ or PDF. Your first book needs no account.')).toBeVisible()
    })
    await step('When the guest adds a book file', async () => {
      await page.getByRole('button', { name: 'Upload a book' }).click()
      await page.getByRole('dialog').locator('input[type="file"]').setInputFiles(FILE)
    })
    await step('Then the book opens by itself, and the guest can read it', async () => {
      await expectBookOpen(page)
    })
  })
})

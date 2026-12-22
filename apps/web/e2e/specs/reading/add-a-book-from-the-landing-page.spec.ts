import { test, expect } from '../../support/test'
import { addBook, expectFirstRun, openBook } from '../../support/library'
import { expectSkyMoves, expectSkyStill } from '../../support/landing'
import { expectBookOpen } from '../../support/readingScreen'

// Web only: the Android app has no landing page.
test.describe('Landing page', () => {
  test('Guest stops the sky, reads how to connect an assistant and adds a book', { tag: ['@story-1', '@web'] }, async ({ page, step }) => {
    await step('Given a guest on the landing page, under a sky that moves', async () => {
      await expectFirstRun(page)
      await expect(page.getByRole('heading', { level: 1, name: 'Beyond the last page.' })).toBeVisible()
      await expectSkyMoves(page)
    })
    await step('When the guest pauses the motion', async () => {
      await page.getByRole('button', { name: 'Pause motion' }).click()
    })
    await step('Then the sky stands still', async () => {
      await expectSkyStill(page)
    })
    await step('When the guest resumes the motion and scrolls to the end of the page', async () => {
      await page.getByRole('button', { name: 'Resume motion' }).click()
      await expectSkyMoves(page)
      await page.getByRole('contentinfo').scrollIntoViewIfNeeded()
    })
    await step('Then the sky stands still while the guest does not see it', async () => {
      await expectSkyStill(page)
    })
    await step('When the guest asks how to connect an assistant', async () => {
      await page.getByRole('link', { name: 'Connect an assistant' }).click()
    })
    await step('Then TextStack shows the page about assistants', async () => {
      await expect(page).toHaveURL(/\/en\/mcp\/?$/)
    })
    await step('When the guest goes back and adds a book file', async () => {
      await page.goBack()
      await expectFirstRun(page)
      await addBook(page)
    })
    await step('Then the guest can read the book', async () => {
      await openBook(page)
      await expectBookOpen(page)
    })
  })
})

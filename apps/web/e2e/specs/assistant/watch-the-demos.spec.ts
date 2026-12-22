import { test, expect } from '../../support/test'
import { assistantDemo, drawnPage, holdVideoFiles, readerDemo } from '../../support/landing'

// Web only: the Android app has no landing page.
test.describe('Landing page demos', () => {
  test('Guest sees both demos, and a drawn page in place of a video with no network', { tag: ['@story-1', '@web'] }, async ({ page, step }) => {
    await step('Given a guest on the landing page', async () => {
      await holdVideoFiles(page)
      await page.reload()
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    })
    await step('When the guest scrolls to the demos', async () => {
      await page.getByRole('heading', { name: 'See TextStack in action' }).scrollIntoViewIfNeeded()
    })
    await step('Then the page shows the demo of the reading screen and the demo of an assistant', async () => {
      await expect(readerDemo(page)).toBeVisible()
      await expect(assistantDemo(page)).toBeVisible()
    })
    await step('When the network goes off', async () => {
      await page.context().setOffline(true)
    })
    await step('Then a drawn page of a book is in the place of the reading demo', async () => {
      await expect(drawnPage(page)).toBeVisible()
      await expect(readerDemo(page)).toBeHidden()
      await expect(assistantDemo(page)).toBeHidden()
    })
    await step('When the network comes back', async () => {
      await page.context().setOffline(false)
    })
    await step('Then both demos are back', async () => {
      await expect(readerDemo(page)).toBeVisible()
      await expect(assistantDemo(page)).toBeVisible()
    })
  })
})

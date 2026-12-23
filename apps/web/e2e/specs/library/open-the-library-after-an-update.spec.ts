import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'

// Web only: the Android app has the files of its screens on the device.
test.describe('Library', () => {
  test('Reader with an old tab opens the library after the site got a new version', { tag: ['@story-1', '@web'] }, async ({ page, step }) => {
    let missing = 0
    await step('Given a reader on the landing page, in a tab from before the last update', async () => {
      await signedInReader(page)
      // The old tab asks for a file of the old version. It is gone; the page of the new version names the new file.
      await page.route(/\/LibraryPage[^/]*\.(js|tsx)/, async (route) => {
        if (missing++ > 0) return route.continue()
        return route.fulfill({ status: 404, contentType: 'text/html', body: 'Not Found' })
      })
      // The first question for the page gets the answer of the new version: another entry script.
      await page.route(/\/en\/library\/?$/, async (route) => {
        if (route.request().resourceType() !== 'fetch') return route.continue()
        const response = await route.fetch()
        await route.fulfill({ response, body: (await response.text()).replace(/(<script type="module"[^>]*src=")[^"]+/g, '$1/assets/index-new.js') })
      })
    })
    await step('When the reader opens the library', async () => {
      await page.getByRole('banner').getByRole('link', { name: 'Library', exact: true }).click()
    })
    await step('Then the library opens, with no error screen', async () => {
      await expect(page.getByText('Something went wrong').or(page.getByRole('searchbox').first())).toBeVisible()
      await expect(page.getByText('Something went wrong')).toBeHidden()
      expect(missing).toBeGreaterThan(0)
      await expect(page).toHaveURL(/\/en\/library/)
    })
  })
})

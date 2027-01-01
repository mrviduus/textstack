import { test, expect, target } from '../../support/test'
import { signedInReader } from '../../support/account'
import { addBook, openBookPage } from '../../support/library'

// "Share" on the page of a book: the system's share (Telegram where there is none), Copy link, and Kindle.
test.describe('Book page', () => {
  test('Reader sends a book to the Kindle and copies its link from the Share menu', { tag: ['@story-1'] }, async ({ page, step }) => {
    const button = page.getByRole('button', { name: 'Share' })
    const item = (name: string) => page.getByRole('menuitem', { name, exact: true })
    await step('Given a reader with an account on the page of a book', async () => {
      await signedInReader(page)
      await addBook(page)
      await openBookPage(page)
    })
    await step('When the reader opens Share', async () => {
      await button.click()
    })
    await step('Then the menu has Copy link and Send to Kindle, all on the screen', async () => {
      for (const name of ['Copy link', 'Send to Kindle']) await expect(item(name)).toBeInViewport({ ratio: 1 })
      // A bottom sheet on the phone, a menu on a wide screen.
      await expect(page.getByRole('dialog', { name: 'Share' })).toHaveCount(target(page) === 'android' ? 1 : 0)
      // The WebView of the Android app has no system share: Telegram has a row there.
      if (target(page) === 'android') await expect(item('Telegram')).toHaveAttribute('href', /^https:\/\/t\.me\/share\/url\?url=.*%2Fb%3Fk%3D/)
    })
    if (target(page) === 'web') {
      await step('And the menu stays on the screen in a small window and on a narrow phone', async () => {
        const full = page.viewportSize()!
        for (const width of [861, 700, 390, 320]) {
          await page.setViewportSize({ width, height: 700 })
          for (const name of ['Copy link', 'Send to Kindle']) await expect(item(name)).toBeInViewport({ ratio: 1 })
          await expect(page.getByRole('dialog', { name: 'Share' })).toHaveCount(width <= 640 ? 1 : 0)
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `no sideways scroll at ${width}`).toBe(true)
        }
        await page.setViewportSize(full)
      })
    }
    await step('When the reader chooses Send to Kindle, types the Kindle address and sends', async () => {
      await item('Send to Kindle').click()
      const sheet = page.getByRole('dialog', { name: 'Send to Kindle' })
      await sheet.getByLabel('Your Kindle address').fill('e2e.reader@kindle.com')
      await sheet.getByRole('button', { name: 'Send' }).click()
    })
    await step('Then the app says the book is sent to the Kindle', async () => {
      await expect(page.getByRole('status').filter({ hasText: 'Sent to your Kindle' })).toBeVisible()
    })
    await step('When the reader chooses Copy link', async () => {
      if (target(page) === 'web') await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
      await button.click()
      await item('Copy link').click()
    })
    await step('Then the app says that the link is copied', async () => {
      await expect(page.getByRole('status').filter({ hasText: 'The link is copied' })).toBeVisible()
    })
  })
})

import { test, expect, target } from '../../support/test'
import { signedInReader } from '../../support/account'
import { addBook, openBookPage } from '../../support/library'

// "Send to" on the page of a book: Kindle, Telegram, the system's share where it exists, and Copy link.
test.describe('Book page', () => {
  test('Reader sends a book to the Kindle and copies its link from the Send to menu', { tag: ['@story-1'] }, async ({ page, step }) => {
    const button = page.getByRole('button', { name: 'Send to' })
    const item = (name: string) => page.getByRole('menuitem', { name })
    await step('Given a reader with an account on the page of a book', async () => {
      await signedInReader(page)
      await addBook(page)
      await openBookPage(page)
    })
    await step('When the reader opens Send to', async () => {
      await button.click()
    })
    await step('Then the menu has Kindle, Telegram and Copy link, all on the screen', async () => {
      for (const name of ['Kindle', 'Telegram', 'Copy link']) await expect(item(name)).toBeInViewport({ ratio: 1 })
      // A bottom sheet on the phone, a menu on a wide screen.
      await expect(page.getByRole('dialog', { name: 'Send to' })).toHaveCount(target(page) === 'android' ? 1 : 0)
      await expect(item('Telegram')).toHaveAttribute('href', /^https:\/\/t\.me\/share\/url\?url=.*catalog%2Fbooks/)
    })
    if (target(page) === 'web') {
      await step('And the menu stays on the screen in a small window and on a narrow phone', async () => {
        const full = page.viewportSize()!
        for (const width of [861, 700, 390, 320]) {
          await page.setViewportSize({ width, height: 700 })
          for (const name of ['Kindle', 'Copy link']) await expect(item(name)).toBeInViewport({ ratio: 1 })
          await expect(page.getByRole('dialog', { name: 'Send to' })).toHaveCount(width <= 640 ? 1 : 0)
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `no sideways scroll at ${width}`).toBe(true)
        }
        await page.setViewportSize(full)
      })
    }
    await step('When the reader chooses Kindle, types the Kindle address and sends', async () => {
      await item('Kindle').click()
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

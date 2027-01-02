import { test, expect, target } from '../../support/test'
import { signedInReader } from '../../support/account'
import { pressBack } from '../../support/device'
import { openNewBook } from '../../support/library'
import { dragSideMenu, expectBookOpen, onAPhone, openSideMenu, pageText, readerPanel } from '../../support/readingScreen'

test.describe('The side menu of the reading screen on a phone', () => {
  test('Reader pulls the menu out by its handle, opens its sections, and goes back to the same page', { tag: ['@story-1'] }, async ({ page, step }) => {
    const menu = readerPanel(page)
    let firstPage = ''
    await step('Given a reader with an account and a book open on a phone', async () => {
      await signedInReader(page)
      await onAPhone(page)
      await openNewBook(page)
      await expectBookOpen(page)
      firstPage = await pageText(page)
    })
    await step('When the reader pulls the handle from the right edge', async () => {
      await dragSideMenu(page, 'open')
    })
    await step('Then the menu shows the contents, with the chapter the reader is in', async () => {
      await expect(menu.getByRole('heading', { name: 'Contents' })).toBeVisible()
      await expect(menu.getByRole('button', { name: /^The Pond/ })).toHaveAttribute('aria-current', 'true')
      await expect(menu.getByRole('button', { name: /^The Pond/ })).toBeInViewport()
    })
    await step('And each icon opens its own section', async () => {
      for (const name of ['Words', 'Highlights', 'Bookmarks', 'Notes', 'Search', 'Reading settings', 'Contents']) {
        await menu.getByRole('tab', { name }).click()
        await expect(menu.getByRole('heading', { name })).toBeVisible()
      }
    })
    await step('When the reader goes back', async () => {
      if (target(page) === 'android') pressBack()
      else await page.keyboard.press('Escape')
    })
    await step('Then only the menu closes: the book is open on the same page', async () => {
      await expect(menu).toHaveCount(0)
      expect(await pageText(page)).toBe(firstPage)
    })
    await step('When the reader opens the menu with a tap and pushes it back to the right', async () => {
      await openSideMenu(page)
      await expect(menu).toBeInViewport({ ratio: 0.99 })
      await dragSideMenu(page, 'close')
    })
    await step('Then the menu closes, and the page is the same', async () => {
      await expect(menu).toHaveCount(0)
      expect(await pageText(page)).toBe(firstPage)
    })
  })
})

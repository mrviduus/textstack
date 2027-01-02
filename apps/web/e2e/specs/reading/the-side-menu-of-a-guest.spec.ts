import { test, expect } from '../../support/test'
import { openNewBook } from '../../support/library'
import { expectBookOpen, onAPhone, openSideMenu } from '../../support/readingScreen'

test.describe('The side menu of the reading screen on a phone', () => {
  test('Guest has the menu with no report of a problem', { tag: ['@story-1'] }, async ({ page, step }) => {
    await step('Given a guest with a book open on a phone', async () => {
      await onAPhone(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    const menu = await step('When the guest opens the menu', async () => openSideMenu(page))
    await step('Then it has the contents and the settings, and no Report a problem', async () => {
      await expect(menu.getByRole('tab', { name: 'Contents' })).toBeVisible()
      await expect(menu.getByRole('tab', { name: 'Reading settings' })).toBeVisible()
      await expect(menu.getByRole('button', { name: 'Report a problem' })).toHaveCount(0)
    })
  })
})

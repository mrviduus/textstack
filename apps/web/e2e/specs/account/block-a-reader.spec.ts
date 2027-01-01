import { test, expect } from '../../support/test'
import { expectBookInAccount, makeFriends, signedInReader } from '../../support/account'
import { backToLibrary, BOOK, bookOption, expectBookAfterSync, openLibrary, openNewBook } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'
import { openProfile } from '../../support/telegram'

test.describe('Account', () => {
  test('Reader blocks a friend: the shared book goes, and the friend is under Blocked readers until the reader unblocks', { tag: ['@story-20'] }, async ({ page, secondDevice, step }) => {
    // Two readers, and the sync passes that send the book and take it back.
    test.slow()
    const anyaPage = secondDevice
    const run = Math.random().toString(36).slice(2, 7)

    const vasyl = await step('Given Vasyl with an account has the book in the library', async () => {
      const vasyl = await signedInReader(page, `Vasyl ${run}`)
      // The book opens once and closes: that is how the upload ends on both targets.
      await openNewBook(page)
      await expectBookOpen(page)
      await backToLibrary(page)
      await expectBookInAccount(vasyl, BOOK.title)
      return vasyl
    })
    const anya = await step('And Anya with an account on another device is his friend, and reads that book', async () => {
      const anya = await signedInReader(anyaPage, `Anya ${run}`)
      // Setup, not the feature: story 11 makes friends on the screen.
      await makeFriends(anya, vasyl)
      await openLibrary(anyaPage)
      await bookOption(page, 'Who can read')
      const anyaBox = page.getByRole('dialog', { name: 'Who can read' }).getByRole('checkbox', { name: anya.name })
      await anyaBox.click()
      await expect(anyaBox).toBeChecked()
      await page.keyboard.press('Escape')
      await expectBookAfterSync(anyaPage, true)
      return anya
    })
    const sheet = page.getByRole('dialog', { name: anya.name })
    await step('When Vasyl opens the profile and taps Block or report next to Anya', async () => {
      await openProfile(page, vasyl.name)
      await page.getByRole('button', { name: `Block or report ${anya.name}` }).click()
    })
    await step('Then the sheet says what a block does, and offers a report', async () => {
      await expect(sheet.getByText('go from both libraries')).toBeVisible()
      await expect(sheet.getByRole('button', { name: 'Send the report' })).toBeVisible()
    })
    await step('When Vasyl blocks Anya', async () => {
      await sheet.getByRole('button', { name: `Block ${anya.name}` }).click()
    })
    await step('Then Anya is under Blocked readers and is not a friend', async () => {
      await expect(page.getByRole('region', { name: 'Blocked readers' }).getByText(anya.name)).toBeVisible()
      await expect(page.getByRole('button', { name: `Remove ${anya.name}` })).toHaveCount(0)
    })
    await step('And the book goes from the library of Anya after the next sync', async () => {
      await expectBookAfterSync(anyaPage, false)
    })
    await step('When Vasyl unblocks Anya', async () => {
      await page.getByRole('button', { name: `Unblock ${anya.name}` }).click()
    })
    await step('Then she is not in the profile any more, and not a friend again', async () => {
      await expect(page.getByText(anya.name)).toHaveCount(0)
    })
  })
})

import { test, expect } from '../../support/test'
import { expectBookInAccount, makeFriends, signedInReader } from '../../support/account'
import { backToLibrary, BOOK, bookInLibrary, bookOption, expectBookAfterSync, openLibrary, openNewBook } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'
import { openProfile } from '../../support/telegram'

test.describe('Account', () => {
  test('Reader removes a friend, and the shared book goes from the library of the friend', { tag: ['@story-11'] }, async ({ page, secondDevice, step }) => {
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
    await step('When Vasyl opens the profile and taps Remove next to Anya', async () => {
      await openProfile(page, vasyl.name)
      await page.getByRole('button', { name: `Remove ${anya.name}` }).click()
    })
    await step('Then the profile says what goes, and Anya is still a friend', async () => {
      await expect(page.getByText(`Remove ${anya.name} from your friends?`)).toBeVisible()
      await expect(page.getByText('The books you let each other read go from both libraries.')).toBeVisible()
    })
    await step('When Vasyl confirms', async () => {
      await page.getByRole('button', { name: 'Remove', exact: true }).click()
    })
    await step('Then Anya is not under Friends any more', async () => {
      await expect(page.getByText(anya.name)).toHaveCount(0)
    })
    await step('And the book goes from the library of Anya after the next sync', async () => {
      await expectBookAfterSync(anyaPage, false)
    })
    await step('And Vasyl still has the book', async () => {
      await openLibrary(page)
      await expect(bookInLibrary(page)).toBeVisible()
    })
  })
})

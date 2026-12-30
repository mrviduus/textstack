import { test, expect } from '../../support/test'
import { expectBookInAccount, expectReadingPositionInAccount, makeFriends, signedInReader } from '../../support/account'
import { backToLibrary, BOOK, bookInLibrary, bookOption, expectBookAfterSync, openBook, openLibrary, openNewBook } from '../../support/library'
import { expectBookOpen, highlightSelection, openHighlightsList, selectPassage, turnPageAndKeepThePosition } from '../../support/readingScreen'

test.describe('Library', () => {
  test('Reader lets a friend read a book, takes it back, and shares it again', { tag: ['@story-12'] }, async ({ page, secondDevice, step }) => {
    // Two readers, and the sync passes that send the book and the reading position of the first reader.
    test.slow()
    const anyaPage = secondDevice
    const run = Math.random().toString(36).slice(2, 7)
    const whoCanRead = () => page.getByRole('dialog', { name: 'Who can read' })

    const vasyl = await step('Given Vasyl with an account has the book in the library, and read a page of it', async () => {
      const vasyl = await signedInReader(page, `Vasyl ${run}`)
      // The book opens once and closes: that is how the upload ends on both targets. A page turn gives a reading position.
      await openNewBook(page)
      await expectBookOpen(page)
      await turnPageAndKeepThePosition(page)
      await backToLibrary(page)
      await expectBookInAccount(vasyl, BOOK.title)
      await expectReadingPositionInAccount(vasyl)
      return vasyl
    })
    const anya = await step('And Anya with an account on another device is his friend', async () => {
      const anya = await signedInReader(anyaPage, `Anya ${run}`)
      // Setup, not the feature: story 11 makes friends on the screen.
      await makeFriends(anya, vasyl)
      await openLibrary(anyaPage)
      return anya
    })
    await step('When Vasyl opens the book menu and taps Who can read', async () => {
      await bookOption(page, 'Who can read')
      await expect(whoCanRead()).toBeVisible()
    })
    await step('And Vasyl checks Anya', async () => {
      const anyaBox = whoCanRead().getByRole('checkbox', { name: anya.name })
      await expect(anyaBox).not.toBeChecked()
      // The box changes when TextStack has kept the change, not before.
      await anyaBox.click()
      await expect(anyaBox).toBeChecked()
    })
    await step('Then the library of Anya shows the book, from Vasyl', async () => {
      await expectBookAfterSync(anyaPage, true)
      await expect(anyaPage.getByText(`From ${vasyl.name}`)).toBeVisible()
    })
    await step('When Anya opens the book', async () => {
      await openBook(anyaPage)
      await expectBookOpen(anyaPage)
    })
    await step('Then the reading screen shows where Vasyl is in the book', async () => {
      await expect(anyaPage.getByText(new RegExp(`^${vasyl.name} reads · \\d+%$`))).toBeVisible()
    })
    const passage = await step('When Anya marks a passage green', async () => {
      const passage = await selectPassage(anyaPage)
      await highlightSelection(anyaPage, 'green')
      return passage
    })
    await step('And Vasyl unchecks Anya', async () => {
      const anyaBox = whoCanRead().getByRole('checkbox', { name: anya.name })
      await anyaBox.click()
      await expect(anyaBox).not.toBeChecked()
    })
    await step('Then the book goes from the library of Anya after the next sync', async () => {
      await backToLibrary(anyaPage)
      await expectBookAfterSync(anyaPage, false)
    })
    await step('When Vasyl checks Anya again', async () => {
      const anyaBox = whoCanRead().getByRole('checkbox', { name: anya.name })
      await anyaBox.click()
      await expect(anyaBox).toBeChecked()
    })
    await step('Then the book of Anya comes back, with her highlight', async () => {
      await expectBookAfterSync(anyaPage, true)
      await openBook(anyaPage)
      await expectBookOpen(anyaPage)
      await expect((await openHighlightsList(anyaPage)).getByText(passage.word).first()).toBeVisible()
    })
    await step('And Vasyl still has the book', async () => {
      await page.keyboard.press('Escape')
      await expect(whoCanRead()).toBeHidden()
      await expect(bookInLibrary(page)).toBeVisible()
    })
  })
})

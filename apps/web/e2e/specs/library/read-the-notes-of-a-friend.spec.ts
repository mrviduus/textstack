import { test, expect } from '../../support/test'
import { assistantSavesFlashcards, assistantSavesHighlight, assistantSavesInsight, expectBookInAccount, makeFriends, signedInReader } from '../../support/account'
import { backToLibrary, BOOK, bookOption, expectBookAfterSync, openBookPage, openLibrary, openNewBook } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'

// ADR-036 section 5.
test.describe('Library', () => {
  test('Reader sees the highlights, notes and flashcards that a friend shares with a book', { tag: ['@story-12'] }, async ({ page, secondDevice, step }) => {
    test.slow()
    const anyaPage = secondDevice
    const run = Math.random().toString(36).slice(2, 7)
    const whoCanRead = () => page.getByRole('dialog', { name: 'Who can read' })
    const tab = (name: string) => anyaPage.getByRole('tab', { name })

    const vasyl = await step('Given Vasyl has a book with a highlight, a note of his assistant and a flashcard', async () => {
      const vasyl = await signedInReader(page, `Vasyl ${run}`)
      await openNewBook(page)
      await expectBookOpen(page)
      await expectBookInAccount(vasyl, BOOK.title)
      await assistantSavesHighlight(vasyl, BOOK.title, 'The Pond', 'Vasyl likes this place')
      await assistantSavesInsight(vasyl, BOOK.title, 'The pond is a mirror')
      await assistantSavesFlashcards(vasyl, BOOK.title, [{ question: 'Where does it start?', answer: 'At the pond' }])
      return vasyl
    })
    const anya = await step('And Anya with an account on another device is his friend', async () => {
      const anya = await signedInReader(anyaPage, `Anya ${run}`)
      await makeFriends(anya, vasyl)
      await openLibrary(anyaPage)
      return anya
    })
    const whatAnyaSees = () => whoCanRead().getByRole('combobox', { name: `What ${anya.name} sees` })
    await step('When Vasyl checks Anya in Who can read', async () => {
      await backToLibrary(page)
      await bookOption(page, 'Who can read')
      const anyaBox = whoCanRead().getByRole('checkbox', { name: anya.name })
      await anyaBox.click()
      await expect(anyaBox).toBeChecked()
    })
    await step('Then Anya gets the book only: its page has no tab with the name of Vasyl', async () => {
      await expect(whatAnyaSees()).toHaveValue('book')
      await expectBookAfterSync(anyaPage, true)
      const answer = anyaPage.waitForResponse((r) => r.url().includes('/shared-materials'))
      await openBookPage(anyaPage)
      expect((await answer).status()).toBe(404)
      await expect(tab('Notes')).toBeVisible()
      await expect(tab(`From ${vasyl.name}`)).toHaveCount(0)
    })
    await step('When Vasyl chooses Read together for Anya', async () => {
      await whatAnyaSees().selectOption('Read together')
      await expect(whatAnyaSees()).toBeEnabled()
      await expect(whatAnyaSees()).toHaveValue('together')
    })
    await step('And Anya opens the tab with the name of Vasyl on the page of the book', async () => {
      // The page asks the server again at each change of the tab.
      await tab('Notes').click()
      await tab(`From ${vasyl.name}`).click()
    })
    await step('Then the tab shows the highlight, the note and the flashcard of Vasyl', async () => {
      const panel = anyaPage.getByRole('tabpanel')
      await expect(panel.getByText('Vasyl likes this place')).toBeVisible()
      await expect(panel.getByText('The pond is a mirror').first()).toBeVisible()
      await panel.getByText('Where does it start?').click()
      await expect(panel.getByText('At the pond')).toBeVisible()
    })
    await step('When Anya writes a note of her own', async () => {
      await tab('Notes').click()
      await anyaPage.getByRole('button', { name: 'Write a note' }).click()
      await anyaPage.getByRole('textbox', { name: 'Your note' }).fill('I see it too')
      await anyaPage.getByRole('button', { name: 'Save' }).click()
    })
    await step('Then her Notes tab shows only her note', async () => {
      await expect(anyaPage.getByRole('tabpanel').getByText('I see it too').first()).toBeVisible()
      await expect(anyaPage.getByRole('tabpanel').getByText('The pond is a mirror')).toHaveCount(0)
    })
    await step('When Vasyl chooses Book only again', async () => {
      await whatAnyaSees().selectOption('Book only')
      await expect(whatAnyaSees()).toBeEnabled()
      await expect(whatAnyaSees()).toHaveValue('book')
    })
    await step('Then the tab of Vasyl goes from the page, and the note of Anya stays', async () => {
      await tab('Chapters').click()
      await expect(tab(`From ${vasyl.name}`)).toHaveCount(0)
      await tab('Notes').click()
      await expect(anyaPage.getByRole('tabpanel').getByText('I see it too').first()).toBeVisible()
    })
  })
})

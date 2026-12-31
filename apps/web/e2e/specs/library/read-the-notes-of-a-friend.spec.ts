import { test, expect } from '../../support/test'
import { assistantSavesFlashcards, assistantSavesHighlight, assistantSavesInsight, expectBookInAccount, makeFriends, shareBook, signedInReader } from '../../support/account'
import { BOOK, expectBookAfterSync, openBookPage, openLibrary, openNewBook } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'

// ADR-036 section 5. The owner has no screen for this choice yet, so the scenario makes it through the API.
test.describe('Library', () => {
  test('Reader sees the highlights, notes and flashcards that a friend shares with a book', { tag: ['@story-12'] }, async ({ page, secondDevice, step }) => {
    test.slow()
    const anyaPage = secondDevice
    const run = Math.random().toString(36).slice(2, 7)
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
    const anya = await step('And his friend Anya reads the book with his notes', async () => {
      const anya = await signedInReader(anyaPage, `Anya ${run}`)
      await makeFriends(anya, vasyl)
      await shareBook(vasyl, BOOK.title, anya, 'together')
      await openLibrary(anyaPage)
      await expectBookAfterSync(anyaPage, true)
      return anya
    })
    await step('When Anya opens the tab with the name of Vasyl on the page of the book', async () => {
      await openBookPage(anyaPage)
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
    await step('When Vasyl shares only the book', async () => {
      await shareBook(vasyl, BOOK.title, anya, 'book')
    })
    await step('Then the tab of Vasyl goes from the page, and the note of Anya stays', async () => {
      await tab('Chapters').click()
      await expect(tab(`From ${vasyl.name}`)).toHaveCount(0)
      await tab('Notes').click()
      await expect(anyaPage.getByRole('tabpanel').getByText('I see it too').first()).toBeVisible()
    })
  })
})

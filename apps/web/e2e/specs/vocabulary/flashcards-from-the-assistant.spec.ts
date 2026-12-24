import { test, expect } from '../../support/test'
import { assistantSavesFlashcards, signedInReader } from '../../support/account'
import { BOOK, backToLibrary, openBookPage, openNewBook, openNote } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'

// ADR-040 step 2 (#2121): the assistant saves the flashcards that the reader agreed to.
test.describe('Review', () => {
  test('Reader finds the flashcards of their assistant in the book and reviews them', { tag: ['@story-16'] }, async ({ page, step }) => {
    const tab = page.getByRole('tabpanel')
    await step('Given a reader with a book, and an assistant that saved two flashcards about it', async () => {
      const reader = await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      await backToLibrary(page)
      await assistantSavesFlashcards(reader, BOOK.title, [
        { question: 'Why did he go to the woods?', answer: 'To live on purpose.' },
        { question: 'What did he leave?', answer: 'The town.' },
      ])
    })
    await step('When the reader opens the Review tab of the book', async () => {
      await openBookPage(page)
      await page.getByRole('tab', { name: 'Review' }).click()
    })
    await step('Then the tab shows both flashcards, from the assistant', async () => {
      await expect(tab.getByRole('listitem').filter({ hasText: 'From the assistant' })).toHaveCount(2)
      await expect((await openNote(tab, 'Why did he go to the woods?')).getByText('To live on purpose.')).toBeVisible()
    })
    await step('When the reader starts the review of the flashcards', async () => {
      await tab.getByRole('link', { name: 'Review flashcards' }).click()
    })
    await step('Then the review asks the first of the two questions', async () => {
      await expect(page.getByText('1 / 2')).toBeVisible()
      await expect(page.getByText('Why did he go to the woods?')).toBeVisible()
    })
  })
})

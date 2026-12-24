import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { backToLibrary, openBookPage, openNewBook, openNote } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'

// ADR-040 (#2118): a flashcard is a question and an answer that the reader writes about a book.
test.describe('Review', () => {
  test('Reader writes a flashcard about a book, reviews it, edits it and deletes it', { tag: ['@story-16'] }, async ({ page, step }) => {
    const tab = page.getByRole('tabpanel')
    await step('Given a reader on the Review tab of a book', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      await backToLibrary(page)
      await openBookPage(page)
      await page.getByRole('tab', { name: 'Review' }).click()
    })
    await step('When the reader adds a flashcard with a question and an answer', async () => {
      await tab.getByRole('button', { name: 'Add a flashcard' }).click()
      await tab.getByRole('textbox', { name: 'Question' }).fill('Why did he go to the woods?')
      await tab.getByRole('textbox', { name: 'Answer' }).fill('To live on purpose.')
      await tab.getByRole('button', { name: 'Save' }).click()
    })
    await step('Then the tab shows the question', async () => {
      await expect(tab.getByText('Why did he go to the woods?')).toBeVisible()
    })
    await step('When the reader starts the review of the flashcards', async () => {
      await tab.getByRole('link', { name: 'Review flashcards' }).click()
    })
    await step('Then the card asks the question, and shows the answer after a tap', async () => {
      await expect(page.getByText('Why did he go to the woods?')).toBeVisible()
      await expect(page.getByText('1 / 1')).toBeVisible()
      await page.getByRole('button', { name: 'Tap to flip' }).click()
      await expect(page.getByText('To live on purpose.')).toBeVisible()
    })
    await step('When the reader knew the answer and the review ends', async () => {
      await page.getByRole('button', { name: 'Knew' }).click()
      await page.getByRole('button', { name: 'Next' }).click()
      await page.getByRole('button', { name: 'Back to the book' }).click()
    })
    await step('And the reader edits the question', async () => {
      await (await openNote(tab, 'Why did he go to the woods?')).getByRole('button', { name: 'Edit' }).click()
      await tab.getByRole('textbox', { name: 'Question' }).fill('Why did he leave the town?')
      await tab.getByRole('button', { name: 'Save' }).click()
    })
    await step('Then the tab shows the new question', async () => {
      await expect(tab.getByText('Why did he leave the town?')).toBeVisible()
      await expect(tab.getByText('Why did he go to the woods?')).toHaveCount(0)
    })
    await step('When the reader deletes the flashcard and says yes', async () => {
      const card = tab.getByRole('listitem').filter({ hasText: 'Why did he leave the town?' })
      if (!(await card.getByRole('button', { name: 'Delete' }).isVisible())) await openNote(tab, 'Why did he leave the town?')
      await card.getByRole('button', { name: 'Delete' }).click()
      await card.getByRole('group', { name: 'Delete this flashcard? You cannot undo this.' }).getByRole('button', { name: 'Delete' }).click()
    })
    await step('Then the book has no flashcards', async () => {
      await expect(tab.getByText('Why did he leave the town?')).toHaveCount(0)
      await expect(tab.getByRole('link', { name: 'Review flashcards' })).toHaveCount(0)
    })
  })
})

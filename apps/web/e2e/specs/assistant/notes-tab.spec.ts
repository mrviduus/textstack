import { test, expect } from '../../support/test'
import { assistantSavesCheckpoint, expectBookInAccount, signedInReader } from '../../support/account'
import { BOOK, backToLibrary, openBookPage, openNewBook } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'

// #1954: the Notes tab of the book page: the notes about the whole book first, then one group for each chapter.
test.describe('Discuss a chapter', () => {
  test('Reader sees the notes about the whole book first, then the notes of each chapter, on the Notes tab', { tag: ['@story-5'] }, async ({ page, step }) => {
    await step('Given a reader with a book, and an assistant that saved a checkpoint on its second chapter and one on the whole book', async () => {
      const reader = await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      await backToLibrary(page)
      await expectBookInAccount(reader, BOOK.title)
      await assistantSavesCheckpoint(reader, BOOK.title, { topic: 'Why he went to the woods', chapter: 1, conclusions: ['He wanted to live deliberately.'] })
      await assistantSavesCheckpoint(reader, BOOK.title, { topic: 'What the book is about', conclusions: ['A plain life is a rich one.'] })
    })
    await step('When the reader opens the Notes tab of the book page', async () => {
      await openBookPage(page)
      await page.getByRole('tab', { name: 'Notes' }).click()
    })
    const notes = page.getByRole('tabpanel')
    await step('Then the tab shows the whole book first, then the second chapter', async () => {
      await expect(notes.getByRole('heading', { level: 2 })).toHaveText(['The whole book', 'The Woods'])
    })
    await step('And each group has its checkpoint, marked as a discussion', async () => {
      await expect(notes.getByRole('region', { name: 'The whole book' })).toContainText('What the book is about')
      await expect(notes.getByRole('region', { name: 'The Woods' })).toContainText('Why he went to the woods')
      await expect(notes.getByText('Discussion')).toHaveCount(2)
    })
  })
})

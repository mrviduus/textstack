import { test, expect } from '../../support/test'
import { assistantSavesCheckpoint, expectBookInAccount, signedInReader } from '../../support/account'
import { addBook, BOOK, openBookPage } from '../../support/library'

const FIRST = { topic: 'Why Winston keeps a diary', conclusions: ['Writing is his first act of rebellion.'] }
const NEWEST = {
  topic: 'Who controls the past',
  readerThoughts: ['The Party rewrites the records every day.'],
  assistantSuggestions: ['Compare it with how a feed chooses what you see.'],
  conclusions: ['Control of memory is control of the present.'],
  openQuestions: ['Can a person keep a true memory alone?'],
}

test.describe('Discuss a chapter', () => {
  test('Reader sees the checkpoints of their assistant on the page of the book', { tag: ['@story-5'] }, async ({ page, step }) => {
    await step('Given a reader with a book, and an assistant that saved two checkpoints into it', async () => {
      const reader = await signedInReader(page)
      await addBook(page)
      await expectBookInAccount(reader, BOOK.title)
      await assistantSavesCheckpoint(reader, BOOK.title, FIRST)
      await assistantSavesCheckpoint(reader, BOOK.title, NEWEST)
    })
    await step('When the reader opens the page of the book from the library', async () => {
      await openBookPage(page)
    })
    const list = page.getByRole('region', { name: 'Your conversations' })
    await step('Then the page shows the checkpoints, newest first', async () => {
      await expect(list.getByRole('group')).toHaveCount(2)
      await expect(list.getByRole('group').first()).toContainText(NEWEST.topic)
      await expect(list.getByRole('group').last()).toContainText(FIRST.topic)
    })
    await step('When the reader opens the newest checkpoint', async () => {
      await list.getByText(NEWEST.topic).click()
    })
    await step('Then it shows the thoughts, the suggestions, the conclusions and the open questions', async () => {
      const newest = list.getByRole('group').first()
      for (const text of [...NEWEST.readerThoughts, ...NEWEST.assistantSuggestions, ...NEWEST.conclusions, ...NEWEST.openQuestions]) {
        await expect(newest.getByText(text)).toBeVisible()
      }
    })
  })
})

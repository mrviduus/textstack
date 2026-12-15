import { test, expect } from '../../support/test'
import { assistantSavesCheckpoint, expectBookInAccount, expectReadingPositionInAccount, signedInReader } from '../../support/account'
import { BOOK, backToLibrary, openBookPage, openNewBook } from '../../support/library'
import { expectBookOpen, turnPage } from '../../support/readingScreen'

// #1907: the page of the book is a map of its chapters, and what the reader worked out with the assistant is
// under the chapter it is about.
const ABOUT_THE_WOODS = {
  topic: 'Why he went to the woods',
  chapter: 1,
  readerThoughts: ['He wanted a simple life.'],
  assistantSuggestions: ['Compare it with a weekend without a phone.'],
  conclusions: ['He wanted to live deliberately.'],
  openQuestions: ['Can a person keep that pace in a city?'],
}
const ABOUT_THE_BOOK = { topic: 'What the book is about', conclusions: ['A plain life is a rich one.'] }

test.describe('Discuss a chapter', () => {
  test('Reader sees the chapters of the book, where they are, and the conversations of each chapter', { tag: ['@story-5'] }, async ({ page, step }) => {
    await step('Given a reader who read the first pages of a book, and an assistant that saved a checkpoint on its second chapter and one on the whole book', async () => {
      const reader = await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      await turnPage(page)
      await expectReadingPositionInAccount(reader)
      await backToLibrary(page)
      await expectBookInAccount(reader, BOOK.title)
      await assistantSavesCheckpoint(reader, BOOK.title, ABOUT_THE_WOODS)
      await assistantSavesCheckpoint(reader, BOOK.title, ABOUT_THE_BOOK)
    })
    await step('When the reader opens the page of the book from the library', async () => {
      await openBookPage(page)
    })
    const chapters = page.getByRole('region', { name: 'Chapters' })
    const row = (title: string) => chapters.getByRole('listitem').filter({ hasText: title }).first()
    await step('Then the page lists the chapters, and says that the reader is in the first one', async () => {
      await expect(chapters.getByText('The Pond')).toBeVisible()
      await expect(chapters.getByText('The Village')).toBeVisible()
      await expect(row('The Pond')).toContainText('You are here')
    })
    await step('And the second chapter says that it was discussed', async () => {
      await expect(row('The Woods')).toContainText('Discussed')
      await expect(row('The Village')).not.toContainText('Discussed')
    })
    await step('When the reader opens the second chapter and its checkpoint', async () => {
      // The row's mark opens its conversations; its title opens the reading screen (#1923).
      await row('The Woods').getByText('Discussed').click()
      await row('The Woods').getByText(ABOUT_THE_WOODS.topic).click()
    })
    await step('Then it shows the thoughts, the suggestions, the conclusions and the open questions of that conversation', async () => {
      for (const text of [...ABOUT_THE_WOODS.readerThoughts, ...ABOUT_THE_WOODS.assistantSuggestions, ...ABOUT_THE_WOODS.conclusions, ...ABOUT_THE_WOODS.openQuestions]) {
        await expect(row('The Woods').getByText(text)).toBeVisible()
      }
    })
    await step('And the checkpoint about the whole book is in the Whole book part', async () => {
      await expect(chapters.getByText('Whole book')).toBeVisible()
      await expect(chapters.getByText(ABOUT_THE_BOOK.topic)).toBeVisible()
    })
  })
})

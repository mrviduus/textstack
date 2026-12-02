import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { expectTheChatOpens, fakeAssistant } from '../../support/fakes'
import { BOOK, openNewBook } from '../../support/library'
import { expectBookOpen, readToTheEndOfTheChapter } from '../../support/readingScreen'

test.describe('Discuss a chapter', () => {
  test('Reader shares a chapter with the assistant and opens the chat', { tag: ['@story-5'] }, async ({ page, step }) => {
    await step('Given a reader with a connected assistant and a book open on the reading screen', async () => {
      await fakeAssistant(page)
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    const discuss = page.getByRole('button', { name: 'Discuss the chapter The Pond with your assistant' })
    await step('When the reader reads to the end of the first chapter', async () => {
      await readToTheEndOfTheChapter(page, discuss)
    })
    await step('Then the reading screen offers to discuss the chapter with the assistant', async () => {
      await expect(discuss).toBeVisible()
    })
    await step('When the reader shares the chapter', async () => {
      await discuss.click()
    })
    await step('Then the reading screen says that the chapter is shared', async () => {
      await expect(page.getByText('The chapter is shared with your assistant.')).toBeVisible()
    })
    await step('And the chat of the assistant opens with the book and the chapter, and asks the assistant to read the shared chapter', async () => {
      await expectTheChatOpens(page, { book: BOOK.title, chapter: 'The Pond' })
    })
  })
})

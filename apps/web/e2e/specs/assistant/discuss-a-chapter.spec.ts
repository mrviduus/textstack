import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { expectTheChatOpens, fakeAssistant } from '../../support/fakes'
import { BOOK, openNewBook } from '../../support/library'
import { expectBookOpen, highlightSelection, readToTheEndOfTheChapter, selectPassage, writeNoteOnHighlight } from '../../support/readingScreen'

const NOTE = 'a thought for the assistant'

test.describe('Discuss a chapter', () => {
  test('Reader shares a chapter with the assistant and opens the chat', { tag: ['@story-5'] }, async ({ page, step }) => {
    // #1984: on Android the sign-in and the first open take half of the usual time, and reading to the end of a
    // chapter turns many pages.
    test.slow()
    await step('Given a reader with a connected assistant and a book open on the reading screen', async () => {
      await fakeAssistant(page)
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    const passage = await step('When the reader highlights a passage of the first chapter and writes a note on it', async () => {
      const passage = await selectPassage(page)
      await highlightSelection(page, 'yellow')
      await writeNoteOnHighlight(page, passage, NOTE)
      return passage
    })
    const discuss = page.getByRole('button', { name: 'Discuss the chapter The Pond with your assistant' })
    await step('When the reader reads to the end of the first chapter', async () => {
      await readToTheEndOfTheChapter(page, discuss)
    })
    await step('Then the reading screen offers to discuss the chapter with the assistant', async () => {
      await expect(discuss).toBeVisible()
    })
    const shared = await step('When the reader shares the chapter', async () => {
      const sent = page.waitForRequest((r) => r.method() === 'POST' && /\/me\/v2\/books\/[0-9a-f-]{36}\/shares$/.test(r.url()))
      await discuss.click()
      return (await sent).postDataJSON() as { notes: { kind: string; text?: string; note?: string; fraction?: number }[] }
    })
    await step('Then the shared chapter carries the highlight, its note and how far the reader is', async () => {
      const highlight = shared.notes.find((n) => n.kind === 'highlight')
      expect(highlight?.text).toContain(passage.word)
      expect(highlight?.note).toBe(NOTE)
      expect(shared.notes.find((n) => n.kind === 'position')?.fraction).toBeGreaterThan(0)
    })
    await step('And the reading screen says that the chapter is shared', async () => {
      await expect(page.getByText('The chapter is shared with your assistant.')).toBeVisible()
    })
    await step('And the chat of the assistant opens with the book and the chapter, and asks the assistant to read the shared chapter', async () => {
      await expectTheChatOpens(page, { book: BOOK.title, chapter: 'The Pond' })
    })
  })
})

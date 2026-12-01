import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { openHighlights, openNewBook } from '../../support/library'
import { expectBookOpen, highlightSelection, selectPassage, writeNoteOnHighlight } from '../../support/readingScreen'

const NOTE = 'a note from the scenario'

test.describe('Highlight with a note', () => {
  test('Reader highlights a passage, writes a note and finds both on the Highlights page', { tag: ['@story-4'] }, async ({ page, step }) => {
    await step('Given a reader with an account and a book open on the reading screen', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    const passage = await step('When the reader selects a passage and marks it green', async () => {
      const passage = await selectPassage(page)
      await highlightSelection(page, 'green')
      return passage
    })
    await step('And the reader writes a note on the highlight', async () => {
      await writeNoteOnHighlight(page, passage, NOTE)
    })
    await step('When the reader opens the Highlights page', async () => {
      await openHighlights(page)
    })
    await step('Then the Highlights page shows the passage, the note and the book', async () => {
      await expect(page.getByText(passage.word, { exact: true }).first()).toBeVisible()
      await expect(page.getByText(NOTE).first()).toBeVisible()
      await expect(page.getByText('E2E V2 sync').first()).toBeVisible()
    })
  })
})

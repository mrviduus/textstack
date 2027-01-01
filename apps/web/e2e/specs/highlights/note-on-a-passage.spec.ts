import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { openHighlights, openNewBook } from '../../support/library'
import { expectBookOpen, selectPassage, writeNoteOnSelection } from '../../support/readingScreen'

const NOTE = 'a note with one tap'

test.describe('Highlight with a note', () => {
  test('Reader writes a note on a passage at once, with no tap on a highlight first', { tag: ['@story-4'] }, async ({ page, step }) => {
    await step('Given a reader with an account and a book open on the reading screen', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    const passage = await step('When the reader selects a passage, taps Note and writes', async () => {
      const passage = await selectPassage(page)
      await writeNoteOnSelection(page, NOTE)
      return passage
    })
    await step('And the reader opens the Highlights page', async () => {
      await openHighlights(page)
    })
    await step('Then the Highlights page shows the passage and the note', async () => {
      await expect(page.getByText(passage.word, { exact: true }).first()).toBeVisible()
      await expect(page.getByText(NOTE).first()).toBeVisible()
    })
  })
})

import { test, expect } from '../../support/test'
import { noteWrittenOnAnotherDevice, signedInReader } from '../../support/account'
import { openHighlights, openNewBook } from '../../support/library'
import { expectBookOpen, highlightSelection, selectPassage } from '../../support/readingScreen'

const MINE = 'my own words about this'
const THEIRS = 'written on the other device'

// #2126: a note written on two devices. No text is lost and no text is written over in silence: the reader decides.
test.describe('Highlight with a note', () => {
  test('Reader writes a note that another device changed meanwhile, sees both notes and saves their own', { tag: ['@story-4'] }, async ({ page, step }) => {
    const notice = page.getByText('This note changed on another device.')
    const reader = await step('Given a reader with an account and a book open on the reading screen', async () => {
      const reader = await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      return reader
    })
    const passage = await step('And the reader marks a passage green', async () => {
      const passage = await selectPassage(page)
      await highlightSelection(page, 'green')
      return passage
    })
    await step('When the reader types a note on the highlight', async () => {
      await page.mouse.click(passage.x, passage.y)
      await page.getByPlaceholder('Add a note...').fill(MINE)
    })
    await step('And another device saves a note on the same highlight', async () => {
      await noteWrittenOnAnotherDevice(reader, THEIRS)
    })
    await step('And the reader saves their note', async () => {
      await page.getByRole('button', { name: 'Save', exact: true }).click()
    })
    await step('Then the reader sees both notes', async () => {
      // The Android app sends a note about 10 s after the save.
      await expect(notice).toBeVisible({ timeout: 30_000 })
      await expect(page.getByText(`Your note: ${MINE}`)).toBeVisible()
      await expect(page.getByText(`The saved note: ${THEIRS}`)).toBeVisible()
    })
    await step('When the reader chooses their own note', async () => {
      await page.getByRole('button', { name: 'Save my note' }).click()
      await expect(notice).toBeHidden()
    })
    await step('Then the Highlights page shows it', async () => {
      await openHighlights(page)
      await expect(page.getByText(MINE).first()).toBeVisible()
    })
  })
})

import { test, expect, target } from '../../support/test'
import { signedInReader } from '../../support/account'
import { openHighlights, openNewBook } from '../../support/library'
import { expectBookOpen, highlightSelection, pageText, selectPassage } from '../../support/readingScreen'

const NOTE = 'a note before the next page'

// #2126: the editor closes with the page its highlight is on, and the note is kept.
test.describe('Highlight with a note', () => {
  test('Reader types a note, turns the page without saving, and the note is kept', { tag: ['@story-4'] }, async ({ page, step }) => {
    const field = page.getByPlaceholder('Add a note...')
    await step('Given a reader with an account and a book open on the reading screen', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    const passage = await step('And the reader marks a passage green', async () => {
      const passage = await selectPassage(page)
      await highlightSelection(page, 'green')
      return passage
    })
    await step('When the reader types a note on the highlight and does not save it', async () => {
      const height = await page.evaluate(() => innerHeight)
      await page.mouse.click(passage.x, passage.y)
      await field.fill(NOTE)
      // The keyboard takes a part of the window; the page of the book keeps its size, so the turn is a real one.
      if (target(page) === 'android') await expect.poll(() => page.evaluate(() => innerHeight), { message: 'the keyboard opens' }).toBeLessThan(height)
    })
    await step('And the reader turns the page', async () => {
      const before = await pageText(page)
      if (target(page) === 'web') {
        // The arrow at the side of the screen: with the cursor in the note, an arrow key moves the cursor.
        await page.getByRole('button', { name: 'Next page' }).last().click()
      } else {
        // The empty margin beside the title: the card and the keyboard cover the lower part of the screen.
        const width = await page.evaluate(() => innerWidth)
        await page.mouse.click(width * 0.97, 100)
      }
      await expect.poll(async () => { const now = await pageText(page); return now !== '' && now !== before }, { message: 'the next page' }).toBe(true)
    })
    await step('Then the note editor is closed', async () => {
      await expect(field).toBeHidden()
    })
    await step('And the Highlights page shows the note', async () => {
      await openHighlights(page)
      await expect(page.getByText(NOTE).first()).toBeVisible()
    })
  })
})

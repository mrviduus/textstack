import { test, expect, target } from '../../support/test'
import { goHome, launch } from '../../support/device'
import { assistantSavesHighlight, expectHighlightPlacedInAccount, signedInReader } from '../../support/account'
import { BOOK, backToLibrary, openBook, openNewBook } from '../../support/library'
import { expectBookOpen, openHighlightsList, paragraphsOnScreen } from '../../support/readingScreen'

const WORDS = 'The Woods, paragraph 2. I went to the woods'
const NOTE = 'a note from the assistant'

test.describe('Highlight with a note', () => {
  test('Reader finds the highlight of their assistant in the book', { tag: ['@story-4'] }, async ({ page, step }) => {
    const { reader, id } = await step('Given a reader who opened a book once, and an assistant that highlighted words of its second chapter with a note', async () => {
      const reader = await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      await backToLibrary(page)
      return { reader, id: await assistantSavesHighlight(reader, BOOK.title, WORDS, NOTE) }
    })
    await step('When the reader comes back to the app and opens the book again', async () => {
      // The phone syncs when the reader comes back to the app (#1861); the web reads the account when the book opens.
      if (target(page) === 'android') {
        await goHome()
        launch()
        await expect(page.getByText('Synced just now')).toBeVisible({ timeout: 30_000 })
      }
      await openBook(page)
      await expectBookOpen(page)
    })
    const item = page.getByTestId('v2-highlights-list').getByRole('button', { name: new RegExp(WORDS) })
    await step('Then the highlights of the book show the words and the note, and the highlight can be opened', async () => {
      await openHighlightsList(page)
      await expect(item).toBeEnabled({ timeout: 30_000 })
      await expect(item).toContainText(NOTE)
    })
    await step('When the reader opens the highlight', async () => {
      await item.click()
    })
    await step('Then the reading screen shows the highlighted words', async () => {
      await expect.poll(async () => (await paragraphsOnScreen(page)).join(' '), { timeout: 10_000 }).toContain('The Woods, paragraph 2.')
    })
    await step('And TextStack keeps the highlight at its place in the text, with its note', async () => {
      await expectHighlightPlacedInAccount(reader, id, NOTE)
    })
  })
})

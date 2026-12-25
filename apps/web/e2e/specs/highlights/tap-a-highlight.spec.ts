import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { fakeTranslation } from '../../support/fakes'
import { openNewBook } from '../../support/library'
import { closeWordPopup, expectBookOpen, highlightEditor, highlightSelection, openWordCard, pageText, saveFromCard, selectSomeLines } from '../../support/readingScreen'

// #2125: near the edge of the page a tap on a highlight turned the page, and between two lines it opened a word.
test.describe('Open a highlight in the book', () => {
  test('Reader taps a highlight near the edge of the page and between two lines, and its editor opens', { tag: ['@story-4'] }, async ({ page, step }) => {
    let firstPage = ''
    await step('Given a reader with an account and a book open on the reading screen', async () => {
      await fakeTranslation(page)
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      firstPage = await pageText(page)
    })
    await step('And a saved word whose translation shows over it, so the lines are further apart', async () => {
      await openWordCard(page)
      await saveFromCard(page)
      await closeWordPopup(page)
    })
    const at = await step('And the reader marks some lines green', async () => {
      const at = await selectSomeLines(page)
      await highlightSelection(page, 'green')
      return at
    })
    const editorOpensAndThePageStays = async () => {
      await expect(highlightEditor(page)).toBeVisible()
      expect(await pageText(page), 'the page on screen').toBe(firstPage)
    }
    await step('When the reader taps the highlight near the edge of the page', async () => {
      await page.mouse.click(at.nearTheEdge.x, at.nearTheEdge.y)
    })
    await step('Then the editor of the highlight opens, and the page stays', editorOpensAndThePageStays)
    await step('When the reader closes the editor and taps between two lines of the highlight', async () => {
      await closeWordPopup(page)
      await expect(highlightEditor(page)).toBeHidden()
      await page.mouse.click(at.betweenTwoLines.x, at.betweenTwoLines.y)
    })
    await step('Then the editor opens again, and the page stays', editorOpensAndThePageStays)
  })
})

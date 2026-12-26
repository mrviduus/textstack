import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { fakeTranslation } from '../../support/fakes'
import { openNewBook } from '../../support/library'
import { closeWordPopup, expectBookOpen, openWordCard, saveFromCard, translationsOnThePage, wordAtTheEdge } from '../../support/readingScreen'

const LONG = 'Selbstverständlichkeitserklärungen'

// #2130: a long translation over a word at the end of a line was cut at the page edge, and its end was on the next page.
test.describe('See the translation over a saved word', () => {
  test('Reader saves a word at the edge of the page, and its long translation stays on that page', { tag: ['@story-3'] }, async ({ page, step }) => {
    await step('Given a reader with an account and a book open on the reading screen', async () => {
      await fakeTranslation(page, LONG)
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    await step('When the reader saves a word at the right edge of the page', async () => {
      await openWordCard(page, await wordAtTheEdge(page))
      await saveFromCard(page)
      await closeWordPopup(page)
    })
    await step('Then all of its translation is on the page', async () => {
      await expect.poll(async () => (await translationsOnThePage(page)).length, { message: 'the translation over the word' }).toBeGreaterThan(0)
      for (const label of await translationsOnThePage(page)) {
        expect(label.text).toBe(LONG)
        expect(label.left).toBeGreaterThanOrEqual(label.page.left)
        expect(label.right).toBeLessThanOrEqual(label.page.right)
      }
    })
  })
})

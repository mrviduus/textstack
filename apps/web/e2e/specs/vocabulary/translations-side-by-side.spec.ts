import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { fakeTranslation } from '../../support/fakes'
import { openNewBook } from '../../support/library'
import { closeWordPopup, expectBookOpen, openWordCard, saveFromCard, translationsOnThePage, twoWordsSideBySide } from '../../support/readingScreen'

// #2131: the translations of two words side by side were drawn one over the other.
test.describe('See the translation over a saved word', () => {
  test('Reader saves two words side by side, and reads the translation of each', { tag: ['@story-3'] }, async ({ page, step }) => {
    await step('Given a reader with an account and a book open on the reading screen', async () => {
      await fakeTranslation(page, 'verantwortungsvoll')
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    await step('When the reader saves two words that stand side by side', async () => {
      for (const nth of [0, 1]) {
        // Found again each time: the first translation makes the lines higher.
        await openWordCard(page, (await twoWordsSideBySide(page))[nth])
        await saveFromCard(page)
        await closeWordPopup(page)
      }
    })
    await step('Then each word has its translation, and the two do not touch', async () => {
      const pair = async () => (await translationsOnThePage(page)).filter((t) => t.text).sort((a, b) => a.left - b.left)
      await expect.poll(async () => (await pair()).length, { message: 'the translations on the page' }).toBeGreaterThan(1)
      const labels = await pair()
      for (const a of labels) for (const b of labels) {
        if (a !== b && Math.abs(a.top - b.top) < 5) expect(a.right < b.left || b.right < a.left, `${a.left}–${a.right} and ${b.left}–${b.right}`).toBe(true)
      }
    })
  })
})

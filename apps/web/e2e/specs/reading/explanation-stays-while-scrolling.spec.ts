import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { EXPLANATION, fakeExplanation, fakeTranslation } from '../../support/fakes'
import { openNewBook } from '../../support/library'
import { chooseScrolledMode, expectBookOpen, scrollALittle, selectAWord } from '../../support/readingScreen'

// #2126: each small scroll threw the explanation of a selection away and asked for its translation again.
test.describe('Explain a passage', () => {
  test('Reader scrolls a little while they read an explanation, and the explanation stays', { tag: ['@story-3'] }, async ({ page, step }) => {
    let translations = 0
    const explanation = page.getByText(EXPLANATION)
    await step('Given a reader with an account and a book open in scrolled mode', async () => {
      await fakeExplanation(page)
      await fakeTranslation(page)
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      await chooseScrolledMode(page)
    })
    await step('And the reader selects a word and asks for its explanation', async () => {
      await selectAWord(page)
      await page.getByRole('button', { name: 'Explain in context' }).click()
      await expect(explanation).toBeVisible()
      page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/translate')) translations++ })
    })
    await step('When the reader scrolls a little, three times', async () => {
      for (let i = 0; i < 3; i++) await scrollALittle(page)
    })
    await step('Then the explanation is still there, and nothing was translated again', async () => {
      await expect(explanation).toBeVisible()
      expect(translations).toBe(0)
    })
  })
})

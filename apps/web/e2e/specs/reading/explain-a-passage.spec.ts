import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { EXPLANATION, fakeExplanation, fakeTranslation } from '../../support/fakes'
import { openNewBook } from '../../support/library'
import { expectBookOpen, selectedText, selectSomeLines } from '../../support/readingScreen'

// #2129: a passage over 100 characters was explained by its first word only, and the card did not say so.
test.describe('Explain a passage', () => {
  test('Reader selects a long passage, and the explanation is about all of it', { tag: ['@story-3'] }, async ({ page, step }) => {
    await step('Given a reader with an account and a book open on the reading screen', async () => {
      await fakeExplanation(page)
      await fakeTranslation(page)
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    const words = (text: string) => text.replace(/\s+/g, ' ').trim()
    const passage = await step('When the reader selects a passage of more than 100 characters', async () => {
      await selectSomeLines(page, 120)
      const text = words((await selectedText(page))!.text)
      expect(text.length).toBeGreaterThan(100)
      expect(text.length).toBeLessThanOrEqual(500)
      return text
    })
    const asked = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/explain'))
    await step('And the reader asks for an explanation', async () => {
      await page.getByRole('button', { name: 'Explain in context' }).click()
    })
    await step('Then the explanation is about the whole passage', async () => {
      expect(words((await asked).postDataJSON().word)).toBe(passage)
      await expect(page.getByText(EXPLANATION)).toBeVisible()
    })
  })
})

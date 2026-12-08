import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { openNewBook } from '../../support/library'
import { systemTextMenuShown } from '../../support/device'
import { expectBookOpen, longPressWord } from '../../support/readingScreen'

// #1854: the system text menu (Copy, Select all, …) came back over the selection bar more than once. Android
// only: the system menu is the shell's, and only a real long press opens it.
test.describe('Select text in a book', () => {
  test('Reader holds a finger on a word and sees only the TextStack selection bar', { tag: ['@story-4', '@android'] }, async ({ page, step }) => {
    await step('Given a reader with an account and a book open on the reading screen', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    await step('When the reader holds a finger on a word of the book', async () => {
      await longPressWord(page)
    })
    await step('Then the TextStack selection bar shows', async () => {
      await expect(page.getByRole('button', { name: 'Highlight green' })).toBeVisible()
    })
    await step('And the system text menu does not show', async () => {
      // The system menu comes a moment after the selection: look more than once.
      for (let i = 0; i < 3; i++) {
        expect(systemTextMenuShown(), 'the system text menu is on the screen').toBe(false)
        await page.waitForTimeout(500)
      }
    })
  })
})

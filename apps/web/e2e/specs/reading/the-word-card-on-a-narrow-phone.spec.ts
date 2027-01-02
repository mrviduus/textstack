import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { fakeExplanation, fakeTranslation } from '../../support/fakes'
import { openNewBook } from '../../support/library'
import { expectBookOpen, selectPassage } from '../../support/readingScreen'

// The tools of the card wrapped, and Save stood between two rows. Web only: the width of the emulator does not change.
test.describe('The word card on a narrow phone', () => {
  test('Reader sees every button of the card in two even rows, and Save stays there under a long explanation', { tag: ['@story-4', '@web'] }, async ({ page, step }) => {
    const button = (name: string | RegExp) => page.getByRole('button', { name })
    const row = async (names: (string | RegExp)[]) => {
      const boxes = await Promise.all(names.map(async (name) => (await button(name).boundingBox())!))
      for (const b of boxes) {
        expect(b.width, 'room for a finger').toBeGreaterThanOrEqual(48)
        expect(b.height, 'room for a finger').toBeGreaterThanOrEqual(48)
        expect(Math.abs(b.y + b.height / 2 - boxes[0].y - boxes[0].height / 2), 'one row').toBeLessThan(1)
        expect(b.x >= 0 && b.x + b.width <= 360, 'on the screen').toBe(true)
      }
    }
    await step('Given a reader with an account and a book open on a phone 360 px wide', async () => {
      await fakeTranslation(page)
      await fakeExplanation(page, 'What the word means here. '.repeat(60))
      await signedInReader(page)
      await openNewBook(page)
      await page.setViewportSize({ width: 360, height: 740 })
      await expectBookOpen(page)
    })
    await step('When the reader selects a word', async () => {
      await selectPassage(page)
      await expect(button('Save to vocabulary')).toBeEnabled()
    })
    await step('Then the colours and Note are in one row, and the tools and Save in the next one', async () => {
      // The card grows out of the word: its buttons have their size when it is open.
      await expect(async () => {
        await row(['Highlight yellow', 'Highlight green', 'Highlight pink', 'Highlight blue', 'Write a note'])
        await row([/^Explain/, 'Listen to pronunciation', /^Copy/, 'Save to vocabulary'])
      }).toPass()
    })
    await step('When the reader asks for an explanation, and it is longer than the card', async () => {
      await button(/^Explain/).click()
      await expect(page.locator('.reader-card__explain')).toContainText('What the word means here.')
    })
    await step('Then Save is on the screen with no scroll', async () => {
      await expect(button('Save to vocabulary')).toBeInViewport({ ratio: 1 })
    })
    await step('When the reader closes the card', async () => {
      await button('Close').click()
    })
    await step('Then the card is gone', async () => {
      await expect(page.locator('.reader-card')).toHaveCount(0)
    })
  })
})

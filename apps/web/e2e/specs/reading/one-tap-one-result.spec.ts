import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { fakeTranslation } from '../../support/fakes'
import { openNewBook } from '../../support/library'
import { closeWordPopup, expectBookOpen, openWordCard, pageText, saveFromCard, turnPage, wordIn, wordOnScreen } from '../../support/readingScreen'

// #2128: the gesture contract of the reading screen. A long press opens a card; a tap opens one on a saved word only.
test.describe('Tap in a book', () => {
  // Android only: with a mouse there are no bars to tap for, and the arrows turn the page.
  test('Reader taps text, a saved word and the margin near the edge of the page, and each tap does one thing', { tag: ['@story-4', '@android'] }, async ({ page, step }) => {
    const bars = page.locator('main[data-bars]')
    const card = page.locator('.reader-card')
    const nearTheEdge = { left: 0.78, right: 0.92, bottom: 0.45 }
    let firstPage = ''
    const thePageStays = async () => expect(await pageText(page), 'the page on screen').toBe(firstPage)
    await step('Given a reader with an account and a book open, with the controls hidden', async () => {
      await fakeTranslation(page)
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      await expect(bars).toHaveAttribute('data-bars', 'hidden')
      firstPage = await pageText(page)
    })
    const word = (await wordIn(page, nearTheEdge))!
    await step('When the reader taps an ordinary word near the edge of the page', async () => {
      await page.mouse.click(word.x, word.y)
    })
    await step('Then the reader controls show, no card opens, and the page stays', async () => {
      await expect(bars).toHaveAttribute('data-bars', 'shown')
      await expect(card).toHaveCount(0)
      await thePageStays()
    })
    await step('When the reader holds the word and saves it from its card', async () => {
      await openWordCard(page, word)
      await saveFromCard(page)
      await closeWordPopup(page)
      await expect(card).toHaveCount(0)
    })
    await step('And the reader taps the saved word', async () => {
      const saved = (await wordIn(page, nearTheEdge, word.word) ?? await wordIn(page, { left: 0, right: 1, bottom: 0.9 }, word.word))!
      await page.mouse.click(saved.x, saved.y)
    })
    await step('Then the card of the word opens, and the page stays', async () => {
      await expect(page.getByRole('dialog', { name: word.word })).toBeVisible()
      await thePageStays()
    })
    await step('When the reader taps ordinary text', async () => {
      const other = await wordOnScreen(page)
      expect(other.word, 'a word that is not saved').not.toBe(word.word)
      await page.mouse.click(other.x, other.y)
    })
    await step('Then the card closes, and nothing more happens', async () => {
      await expect(card).toHaveCount(0)
      await expect(bars).toHaveAttribute('data-bars', 'hidden')
      await thePageStays()
    })
    await step('And a tap on the empty margin opens the next page', async () => {
      await turnPage(page)
    })
  })
})

import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { fakeTranslation } from '../../support/fakes'
import { openNewBook } from '../../support/library'
import { closeWordPopup, expectBookOpen, saveFromCard, selectAPhrase, wordIn } from '../../support/readingScreen'

// #2128: a tap on a word of a saved phrase opened the card of that one word.
test.describe('Save a phrase', () => {
  test('Reader saves a phrase, taps one of its words, and sees the card of the whole phrase', { tag: ['@story-3'] }, async ({ page, step }) => {
    await step('Given a reader with an account and a book open on the reading screen', async () => {
      await fakeTranslation(page)
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    const phrase = await step('When the reader selects a phrase and saves it', async () => {
      const phrase = await selectAPhrase(page)
      await saveFromCard(page)
      await closeWordPopup(page)
      await expect(page.locator('.reader-card')).toHaveCount(0)
      return phrase
    })
    await step('And the reader taps one word of the phrase', async () => {
      const word = (await wordIn(page, { left: 0, right: 1, bottom: 0.9 }, phrase.match(/\p{L}{4,}/u)![0]))!
      await page.mouse.click(word.x, word.y)
    })
    await step('Then the card is about the whole phrase', async () => {
      await expect(page.getByRole('dialog', { name: phrase })).toBeVisible()
    })
  })
})

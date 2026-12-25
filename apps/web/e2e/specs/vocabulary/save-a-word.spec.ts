import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { fakeTranslation, TRANSLATION } from '../../support/fakes'
import { openNewBook, openVocabulary } from '../../support/library'
import { expectBookOpen, openWordCard, saveFromCard } from '../../support/readingScreen'

test.describe('Save a word', () => {
  test('Reader selects a word, sees its translation, saves it and finds the word in the vocabulary', { tag: ['@story-3'] }, async ({ page, step }) => {
    await step('Given a reader with an account and a book open on the reading screen', async () => {
      await fakeTranslation(page)
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    const word = await step('When the reader selects a word', async () => {
      return openWordCard(page)
    })
    await step('Then a card at the bottom of the screen shows the word with its translation', async () => {
      await expect(page.getByText(word, { exact: true }).first()).toBeVisible()
      await expect(page.getByText(TRANSLATION).first()).toBeVisible()
    })
    await step('When the reader taps Save on the card', async () => {
      await saveFromCard(page)
    })
    await step('When the reader opens the vocabulary', async () => {
      await openVocabulary(page)
    })
    await step('Then the vocabulary shows the word with its translation', async () => {
      await expect(page.getByText(word, { exact: true }).first()).toBeVisible()
      await expect(page.getByText(TRANSLATION).first()).toBeVisible()
    })
  })
})

import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { fakeTranslation, TRANSLATION } from '../../support/fakes'
import { openNewBook, openVocabulary } from '../../support/library'
import { expectBookOpen, tapWord } from '../../support/readingScreen'

test.describe('Save a word', () => {
  test('Reader taps a word, sees its translation and finds the word in the vocabulary', { tag: ['@story-3'] }, async ({ page, step }) => {
    await step('Given a reader with an account and a book open on the reading screen', async () => {
      await fakeTranslation(page)
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    const word = await step('When the reader taps a word', async () => {
      return tapWord(page)
    })
    await step('Then the reading screen shows the word with its translation', async () => {
      await expect(page.getByText(word, { exact: true }).first()).toBeVisible()
      await expect(page.getByText(TRANSLATION).first()).toBeVisible()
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

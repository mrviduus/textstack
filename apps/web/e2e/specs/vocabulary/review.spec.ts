import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { fakeTranslation, TRANSLATION } from '../../support/fakes'
import { openNewBook, openVocabulary } from '../../support/library'
import { expectBookOpen, openWordCard, saveFromCard } from '../../support/readingScreen'

test.describe('Review', () => {
  test('Reader reviews a saved word and the review ends', { tag: ['@story-3'] }, async ({ page, step }) => {
    const word = await step('Given a reader with one saved word, in the vocabulary', async () => {
      await fakeTranslation(page)
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      const word = await openWordCard(page)
      await saveFromCard(page)
      await expect(page.getByText(TRANSLATION).first()).toBeVisible()
      await openVocabulary(page)
      await expect(page.getByText(word, { exact: true }).first()).toBeVisible()
      return word
    })
    await step('When the reader starts a review', async () => {
      await page.getByRole('button', { name: /Practice/ }).first().click()
    })
    await step('Then the review shows the new word with its meaning', async () => {
      await expect(page.getByText('New Word')).toBeVisible()
      await expect(page.getByText(word, { exact: true }).first()).toBeVisible()
      await expect(page.getByText(TRANSLATION).first()).toBeVisible()
    })
    await step('When the reader continues and turns the card', async () => {
      await page.getByRole('button', { name: 'Continue' }).click()
      await page.getByText('Tap to flip').click()
    })
    await step('And the reader answers that they knew the word', async () => {
      await page.getByRole('button', { name: 'Knew' }).click()
    })
    await step('Then the review says that the answer is correct, and names the new stage of the word', async () => {
      await expect(page.getByText('Correct!')).toBeVisible()
      await expect(page.getByText('New → Recognition')).toBeVisible()
    })
    await step('When the reader goes to the next word', async () => {
      await page.getByRole('button', { name: 'Next' }).click()
    })
    await step('Then the review ends, with a way back to the vocabulary', async () => {
      await expect(page.getByRole('button', { name: 'Back to vocabulary' })).toBeVisible()
    })
  })
})

import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { EXPLANATION, fakeExplanation, fakeTranslation, TRANSLATION } from '../../support/fakes'
import { openNewBook } from '../../support/library'
import { expectBookOpen, openWordCard, turnOffTranslation } from '../../support/readingScreen'

// #2107: translation is an option of the reading screen; the explanation comes first.
test.describe('Explain a word', () => {
  test('Reader who turned translation off selects a word, reads its explanation, and asks for the translation', { tag: ['@story-3'] }, async ({ page, step }) => {
    await step('Given a reader with an account and a book open on the reading screen', async () => {
      await fakeExplanation(page)
      await fakeTranslation(page)
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    await step('And the reader turned off Translation in the reading settings', async () => {
      await turnOffTranslation(page)
    })
    const card = await step('When the reader selects a word', async () => {
      return page.getByRole('dialog', { name: await openWordCard(page) })
    })
    await step('Then the card explains the word, with no translation', async () => {
      await expect(card.getByText(EXPLANATION)).toBeVisible()
      await expect(card.getByText(TRANSLATION)).toHaveCount(0)
    })
    await step('When the reader taps Translate on the card', async () => {
      await card.getByRole('button', { name: 'Translate', exact: true }).click()
    })
    await step('Then the card shows the translation and the explanation', async () => {
      await expect(card.getByText(TRANSLATION)).toBeVisible()
      await expect(card.getByText(EXPLANATION)).toBeVisible()
    })
  })
})

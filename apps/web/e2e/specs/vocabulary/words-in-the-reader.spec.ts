import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { fakeTranslation, TRANSLATION } from '../../support/fakes'
import { openNewBook } from '../../support/library'
import { closeWordPopup, expectBookOpen, openContents, openWordCard, saveFromCard } from '../../support/readingScreen'

// #1958: the reading screen lists the words the reader saved from the chapter they are in, in the Contents panel.
test.describe('Save a word', () => {
  test('Reader saves a word and finds it under the chapter in the Words tab of the Contents panel', { tag: ['@story-3'] }, async ({ page, step }) => {
    await step('Given a reader with an account and a book open on the reading screen', async () => {
      await fakeTranslation(page)
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    const word = await step('When the reader selects a word and saves it', async () => {
      const selected = await openWordCard(page)
      await saveFromCard(page)
      await closeWordPopup(page)
      return selected
    })
    const panel = page.getByRole('dialog', { name: 'Contents' })
    await step('And the reader opens the Words tab of the Contents panel', async () => {
      await openContents(page)
      await panel.getByRole('tab', { name: 'Words' }).click()
    })
    await step('Then the tab shows the word with its translation, under This chapter', async () => {
      await expect(panel.getByRole('button', { name: 'This chapter' })).toHaveAttribute('aria-pressed', 'true')
      await expect(panel.getByText(word, { exact: true })).toBeVisible()
      await expect(panel.getByText(TRANSLATION).first()).toBeVisible()
    })
  })
})

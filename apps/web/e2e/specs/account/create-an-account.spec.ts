import { test, expect } from '../../support/test'
import { createAccountOnScreen } from '../../support/account'
import { fakeTranslation, TRANSLATION } from '../../support/fakes'
import { backToLibrary, bookInLibrary, openBook, openHighlights, openLibrary, openNewBook, openVocabularyFromAnyScreen } from '../../support/library'
import { closeWordPopup, expectBookOpen, highlightSelection, openWordCard, pageText, saveFromCard, selectPassage, turnPageAndKeepThePosition, wordOnScreen } from '../../support/readingScreen'

test.describe('Create an account', () => {
  test('Guest creates an account and keeps the book, the reading position, the word and the highlight', { tag: ['@story-6'] }, async ({ page, step }) => {
    // #1986: on Android the guest's book, highlight, word and page turn take most of the usual time.
    test.slow()
    const had = await step('Given a guest who added a book, made a highlight, saved a word and turned a page', async () => {
      await fakeTranslation(page)
      await openNewBook(page)
      await expectBookOpen(page)
      const passage = await selectPassage(page)
      await highlightSelection(page, 'green')
      const word = await openWordCard(page, await wordOnScreen(page, 1))
      await saveFromCard(page)
      await closeWordPopup(page)
      await turnPageAndKeepThePosition(page)
      return { passage: passage.word, word, position: await pageText(page) }
    })
    await step('When the guest creates an account', async () => {
      await backToLibrary(page)
      await createAccountOnScreen(page)
    })
    await step('Then the library shows the book', async () => {
      await openLibrary(page)
      await expect(bookInLibrary(page)).toBeVisible()
    })
    await step('And the book opens at the same reading position', async () => {
      await openBook(page)
      await expect.poll(() => pageText(page)).toBe(had.position)
    })
    await step('And the Highlights page shows the highlight', async () => {
      await openHighlights(page)
      await expect(page.getByText(had.passage, { exact: true }).first()).toBeVisible()
    })
    await step('And the vocabulary shows the word with its translation', async () => {
      await openVocabularyFromAnyScreen(page)
      await expect(page.getByText(had.word, { exact: true }).first()).toBeVisible()
      await expect(page.getByText(TRANSLATION).first()).toBeVisible()
    })
  })
})

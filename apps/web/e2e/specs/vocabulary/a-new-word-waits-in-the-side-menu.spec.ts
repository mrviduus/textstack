import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { fakeTranslation } from '../../support/fakes'
import { backToLibrary, openBook, openNewBook } from '../../support/library'
import { closeReaderPanel, expectBookOpen, onAPhone, openSideMenu, openWordCard, readerPanel, saveFromCard, sideHandle } from '../../support/readingScreen'

test.describe('The side menu of the reading screen on a phone', () => {
  test('Reader saves a word, and the menu says that it is new until the reader looks at it', { tag: ['@story-3'] }, async ({ page, step }) => {
    const menu = readerPanel(page)
    await step('Given a reader with an account and a book open on a phone', async () => {
      await fakeTranslation(page)
      await signedInReader(page)
      await onAPhone(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    const word = await step('When the reader saves a word', async () => {
      const selected = await openWordCard(page)
      await saveFromCard(page)
      return selected
    })
    await step('Then the handle of the menu has one new thing', async () => {
      await expect(sideHandle(page)).toHaveAccessibleName('Menu, 1 new')
    })
    await step('When the reader leaves the book and opens it again', async () => {
      await backToLibrary(page)
      await openBook(page)
      await expectBookOpen(page)
    })
    await step('Then the new word still waits in the menu', async () => {
      await openSideMenu(page)
      await expect(menu.getByRole('tab', { name: 'Words, 1 new' })).toBeVisible()
    })
    await step('When the reader opens the words', async () => {
      await menu.getByRole('tab', { name: 'Words, 1 new' }).click()
    })
    await step('Then the word is there, and nothing is new', async () => {
      await expect(menu.getByText(word, { exact: true })).toBeVisible()
      await expect(menu.getByRole('tab', { name: 'Words', exact: true })).toBeVisible()
      await closeReaderPanel(page)
      await expect(sideHandle(page)).toHaveAccessibleName('Menu')
    })
  })
})

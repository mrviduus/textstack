import { test, expect, openTextStackAgain } from '../../support/test'
import { signedInReader } from '../../support/account'
import { fakeOpenLibrary, FOUND_BOOK } from '../../support/fakes'
import { openLibrary } from '../../support/library'

test.describe('Library', () => {
  test('Reader finds a book in Open Library and keeps it to read next', { tag: ['@story-9'] }, async ({ page, step }) => {
    const wanted = () => page.getByRole('tabpanel').getByText(FOUND_BOOK.title, { exact: true })
    const wantToReadTab = () => page.getByRole('tab', { name: /Want to read/ })

    await step('Given a reader with an account and an empty library', async () => {
      await fakeOpenLibrary(page)
      await signedInReader(page)
      await openLibrary(page)
    })
    await step('When the reader searches Open Library for Dune', async () => {
      await page.getByRole('link', { name: 'Find a book' }).click()
      await page.getByRole('searchbox', { name: 'Search Open Library' }).fill(FOUND_BOOK.title)
      await page.keyboard.press('Enter')
    })
    await step('Then the results show Dune by Frank Herbert', async () => {
      await expect(page.getByRole('link', { name: new RegExp(`${FOUND_BOOK.title}.*${FOUND_BOOK.author}`) })).toBeVisible()
    })
    await step('When the reader opens the book card and taps Want to read', async () => {
      await page.getByRole('link', { name: new RegExp(FOUND_BOOK.title) }).first().click()
      await expect(page.getByRole('heading', { name: FOUND_BOOK.title })).toBeVisible()
      await page.getByRole('button', { name: 'Want to read' }).click()
      await expect(page.getByRole('button', { name: 'In "Want to read"' })).toBeVisible()
    })
    await step('Then the Want to read tab of the library shows the book, also after the reader opens the app again', async () => {
      page = await openTextStackAgain(page)
      await openLibrary(page)
      await wantToReadTab().click()
      await expect(wanted()).toBeVisible()
    })
    await step('When the reader removes the book from Want to read', async () => {
      await page.getByRole('button', { name: `Remove ${FOUND_BOOK.title}` }).click()
    })
    await step('Then the Want to read tab is empty', async () => {
      await expect(wanted()).toBeHidden()
      await expect(wantToReadTab()).toContainText('0')
    })
  })
})

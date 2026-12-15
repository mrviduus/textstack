import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { openNewBook } from '../../support/library'
import { expectBookOpen, searchTheBook, showReadingBars } from '../../support/readingScreen'

// #1936: the search is the Search tab of the Contents panel, on the phone too; a result opens the book there.
test.describe('Reading', () => {
  test('Reader searches the book from the Contents panel and goes to a result', { tag: ['@story-1'] }, async ({ page, step }) => {
    await step('Given a reader with a book open at its first chapter', async () => {
      await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
    })
    const results = await step('When the reader opens Contents, its Search tab, and types a word of a later chapter', async () => searchTheBook(page, 'Village'))
    await step('Then the results list that chapter', async () => {
      await expect(results.getByRole('button').first()).toContainText('The Village')
    })
    await step('When the reader chooses the first result', async () => {
      await results.getByRole('button').first().click()
    })
    await step('Then the book is at that chapter', async () => {
      await showReadingBars(page)
      await expect(page.getByTestId('v2-status')).toContainText('The Village')
    })
  })
})

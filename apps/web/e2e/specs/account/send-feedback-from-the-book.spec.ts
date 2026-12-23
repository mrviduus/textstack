import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { fakeGitHub } from '../../support/github'
import { openNewBook } from '../../support/library'
import { expectBookOpen, showReadingBars } from '../../support/readingScreen'

// #1859: a problem found while reading is reported from the book itself.
test.describe('Account', () => {
  test('Reader sends feedback from the reading screen and stays in the book', { tag: ['@story-15'] }, async ({ page, step }) => {
    const github = await fakeGitHub()
    const text = 'The page jumps when I turn it'
    try {
      await step('Given a reader with an account and a book open on the reading screen', async () => {
        await signedInReader(page)
        await openNewBook(page)
        await expectBookOpen(page)
      })
      await step('When the reader taps Send feedback in the bar of the reading screen', async () => {
        await showReadingBars(page)
        await page.getByRole('button', { name: 'Send feedback' }).click()
      })
      await step('Then the sheet says the assistant can write it too', async () => {
        await expect(page.getByText('It asks a few questions')).toBeVisible()
      })
      await step('When the reader writes what is wrong and sends it', async () => {
        await page.getByRole('textbox', { name: 'Tell us what\'s on your mind' }).fill(text)
        await page.getByRole('dialog').getByRole('button', { name: 'Send feedback' }).click()
      })
      await step('Then the app thanks the reader, and the book is still open behind the sheet', async () => {
        await expect(page.getByText('Thank you! We got it.')).toBeVisible()
        await expect(page.getByTitle('Book text')).toBeAttached()
      })
      await step('And GitHub has the report, and it says it came from the reading screen', async () => {
        expect(github.issues).toHaveLength(1)
        expect(github.issues[0].body).toContain(text)
        expect(github.issues[0].body).toContain('reading screen')
      })
    } finally {
      await github.close()
    }
  })
})

import { test, expect } from '../../support/test'
import { signedInReader, type Reader } from '../../support/account'
import { fakeGitHub } from '../../support/github'
import { openNewBook } from '../../support/library'
import { expectBookOpen, showReadingBars } from '../../support/readingScreen'

test.describe('Account', () => {
  // One fake GitHub on one port (support/github.ts): the scenarios of this file run one after the other.
  test.describe.configure({ mode: 'serial' })

  test('Reader sends feedback, and it becomes a GitHub issue with no private data', { tag: ['@story-15'] }, async ({ page, step }) => {
    const github = await fakeGitHub()
    const text = 'The book list jumps when I scroll'
    let reader: Reader
    try {
      await step('Given a reader with an account in the library, and GitHub does not answer', async () => {
        reader = await signedInReader(page)
        github.down()
      })
      await step('When the reader taps Send feedback in the header, writes what is wrong and taps Send', async () => {
        await page.getByRole('button', { name: 'Send feedback' }).click()
        await page.getByRole('textbox', { name: 'What is wrong?' }).fill(text)
        await page.getByRole('button', { name: 'Send', exact: true }).click()
      })
      await step('Then the app says that it could not send, and the text stays', async () => {
        await expect(page.getByRole('alert')).toContainText('Could not send')
        await expect(page.getByRole('textbox', { name: 'What is wrong?' })).toHaveValue(text)
      })
      await step('When GitHub answers again and the reader taps Send again', async () => {
        github.up()
        await page.getByRole('button', { name: 'Send', exact: true }).click()
      })
      await step('Then the app thanks the reader', async () => {
        await expect(page.getByText('Thank you! We got it.')).toBeVisible()
      })
      await step('And GitHub has one issue with the text and the label feedback, and no email, name or account id', async () => {
        expect(github.issues).toHaveLength(1)
        const [issue] = github.issues
        expect(issue.body).toContain(text)
        expect(issue.body).toContain('From an account')
        expect(issue.labels).toEqual(['feedback'])
        const all = issue.title + issue.body
        for (const secret of [reader.email, reader.name, reader.id]) expect(all).not.toContain(secret)
      })
    } finally {
      await github.close()
    }
  })

  // #1859: a problem found while reading is reported from the book itself.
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
        await expect(page.getByText('your assistant asks a few questions')).toBeVisible()
      })
      await step('When the reader writes what is wrong and taps Send', async () => {
        await page.getByRole('textbox', { name: 'What is wrong?' }).fill(text)
        await page.getByRole('button', { name: 'Send', exact: true }).click()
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

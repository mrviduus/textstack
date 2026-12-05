import { test, expect } from '../../support/test'
import { signedInReader, type Reader } from '../../support/account'
import { openProfile } from '../../support/telegram'
import { fakeGitHub } from '../../support/github'

test.describe('Account', () => {
  test('Reader sends feedback, and it becomes a GitHub issue with no private data', { tag: ['@story-15'] }, async ({ page, step }) => {
    const github = await fakeGitHub()
    const text = 'The book list jumps when I scroll'
    let reader: Reader
    try {
      await step('Given a reader with an account on the Profile tab, and GitHub does not answer', async () => {
        reader = await signedInReader(page)
        await openProfile(page)
        github.down()
      })
      await step('When the reader taps Send feedback, writes what is wrong and taps Send', async () => {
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
})

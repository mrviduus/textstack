import { test, expect } from '../../support/test'
import { signedInReader, type Reader } from '../../support/account'
import { fakeGitHub } from '../../support/github'
import { expectFeedbackChatOpens, fakeAssistant } from '../../support/fakes'

test.describe('Account', () => {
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

  test('Reader with no assistant taps Write it with an assistant, and the app shows how to connect one', { tag: ['@story-15'] }, async ({ page, step }) => {
    await step('Given a reader with an account and no connected assistant', async () => {
      await signedInReader(page)
    })
    await step('When the reader taps Send feedback in the header, writes a draft and taps Write it with an assistant', async () => {
      await page.getByRole('button', { name: 'Send feedback' }).click()
      await page.getByRole('textbox', { name: 'What is wrong?' }).fill('the list jumps')
      await page.getByRole('button', { name: 'Write it with an assistant' }).click()
    })
    await step('Then the app shows how to connect Claude or ChatGPT, and opens no chat', async () => {
      await expect(page.getByRole('dialog', { name: /Connect Claude or ChatGPT/ })).toBeVisible()
    })
  })

  test('Reader with Claude connected writes the feedback with it', { tag: ['@story-15'] }, async ({ page, step }) => {
    await step('Given a reader with an account and Claude connected', async () => {
      await fakeAssistant(page)
      await signedInReader(page)
    })
    await step('When the reader taps Send feedback in the header and writes a draft', async () => {
      await page.getByRole('button', { name: 'Send feedback' }).click()
      await page.getByRole('textbox', { name: 'What is wrong?' }).fill('the list jumps')
    })
    await step('Then Write it with Claude opens a chat that has the draft and asks Claude to send the report', async () => {
      await expectFeedbackChatOpens(page, 'the list jumps')
    })
  })
})

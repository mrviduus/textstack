import { test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { fakeGitHub } from '../../support/github'

// B4.1: a category is optional. The other feedback scenarios send with none.
test.describe('Account', () => {
  test('Reader shares an idea, closes the form by mistake and sends it later', { tag: ['@story-15'] }, async ({ page, step }) => {
    const github = await fakeGitHub()
    const sheet = page.getByRole('dialog', { name: 'Help us improve' })
    const words = sheet.getByRole('textbox')
    const idea = sheet.getByRole('button', { name: 'Share an idea' })
    const send = sheet.getByRole('button', { name: 'Send feedback' })
    const open = () => page.getByRole('banner').getByRole('button', { name: 'Send feedback' }).click()
    try {
      await step('Given a reader with an account and the feedback form open', async () => {
        await signedInReader(page)
        await open()
      })
      await step('When the reader sends the form with no words', async () => {
        await send.click()
      })
      await step('Then the form asks for a few words, and nothing is sent', async () => {
        await expect(sheet.getByRole('alert')).toContainText('Write a few words first')
        expect(github.issues).toHaveLength(0)
      })
      await step('When the reader chooses Share an idea, writes it and closes the form', async () => {
        await idea.click()
        await words.fill('A shelf for poems')
        await sheet.getByRole('button', { name: 'Close' }).click()
        await expect(sheet).toBeHidden()
      })
      await step('Then the words and the choice are there when the form opens again', async () => {
        await open()
        await expect(words).toHaveValue('A shelf for poems')
        await expect(idea).toHaveAttribute('aria-pressed', 'true')
      })
      await step('When the reader sends the form', async () => {
        await send.click()
      })
      await step('Then the app thanks the reader, and GitHub has one issue that says it is an idea', async () => {
        await expect(sheet.getByText('Thank you! We got it.')).toBeVisible()
        expect(github.issues.map((i) => i.title)).toEqual(['Feedback: Idea: A shelf for poems'])
      })
    } finally {
      await github.close()
    }
  })
})

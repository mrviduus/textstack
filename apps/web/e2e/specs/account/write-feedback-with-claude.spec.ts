import { test } from '../../support/test'
import { signedInReader } from '../../support/account'
import { expectFeedbackChatOpens, fakeAssistant } from '../../support/fakes'

test.describe('Account', () => {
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
      await expectFeedbackChatOpens(page, 'the list jumps', 'Claude')
    })
  })
})

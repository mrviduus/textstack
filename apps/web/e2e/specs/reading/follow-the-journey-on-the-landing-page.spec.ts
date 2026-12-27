import { test, expect } from '../../support/test'
import { demo, expectStage, press, watchRequests } from '../../support/landing'

// Web only: the Android app has no landing page.
test.describe('The journey of a reader on the landing page', () => {
  test('Guest reads, understands, discusses, keeps and reviews in the phone', { tag: ['@story-1', '@web'] }, async ({ page, step }) => {
    const requests = watchRequests(page)
    await step('Given a guest at the phone of the landing page, on a device that asks for reduced motion', async () => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await demo(page).scrollIntoViewIfNeeded()
      await expect(demo(page).getByText('An example. Nothing is sent or saved.')).toBeVisible()
      await expectStage(page, 'Read')
      requests.start()
    })
    await step('When the guest opens the book and selects a passage', async () => {
      await press(page, 'Continue')
      await expect(demo(page).getByText('Retold in our words, not a quotation')).toBeVisible()
      await press(page, 'He does not expect to win')
    })
    await step('Then the card of the passage shows, and it explains the passage', async () => {
      await expectStage(page, 'Understand')
      await press(page, 'Explain in context')
      await expect(demo(page).getByText('Rieux has no promise')).toBeVisible()
    })
    await step('When the guest highlights the passage in green', async () => {
      await press(page, 'Highlight green')
    })
    await step('Then the passage is marked', async () => {
      await expect(demo(page).locator('mark')).toContainText('He does not expect to win')
    })
    await step('When the guest discusses the passage with the assistant', async () => {
      await press(page, 'Discuss with your assistant')
      await expect(demo(page).getByText('Simulated conversation')).toBeVisible()
      await press(page, 'Send')
    })
    await step('Then the assistant answers', async () => {
      await expectStage(page, 'Discuss')
      await expect(demo(page).getByText('Meaning can emerge through solidarity and action')).toBeVisible()
    })
    await step('When the guest saves the insight', async () => {
      await press(page, 'Yes, save it')
    })
    await step('Then the insight and the highlight are with the book', async () => {
      await expectStage(page, 'Keep')
      await expect(demo(page).getByText('From the assistant')).toBeVisible()
      await expect(demo(page).locator('mark')).toContainText('He does not expect to win')
    })
    await step('When the guest reviews the flashcard with the keyboard only', async () => {
      // The focus is on the next control after each step.
      await page.keyboard.press('Enter')
      await expectStage(page, 'Review')
      await page.keyboard.press('Enter')
      await page.keyboard.press('Enter')
    })
    await step('Then the journey is complete, and the demonstration sent no request', async () => {
      await expect(demo(page).getByText('The thought stays with you.')).toBeVisible()
      expect(requests.seen).toEqual([])
    })
    await step('When the guest replays the demonstration', async () => {
      await press(page, 'Replay')
    })
    await step('Then the book is in the library again', async () => {
      await expectStage(page, 'Read')
      await expect(demo(page).getByRole('button', { name: 'Continue' })).toBeVisible()
    })
  })
})

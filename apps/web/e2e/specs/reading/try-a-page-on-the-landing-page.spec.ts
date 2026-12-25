import { test, expect } from '../../support/test'

// Web only: the Android app has no landing page.
test.describe('A page to try on the landing page', () => {
  test('Guest explains a word, highlights the sentence, discusses it and saves the thought', { tag: ['@story-1', '@web'] }, async ({ page, step }) => {
    const example = page.getByRole('figure', { name: 'An example page on the reading screen' })
    const next = (name: string) => example.getByRole('button', { name }).click()
    await step('Given a guest who sees the example page of a book', async () => {
      await example.scrollIntoViewIfNeeded()
      await expect(example.getByText('An example. Nothing is sent or saved.')).toBeVisible()
    })
    await step('When the guest taps the underlined word', async () => {
      await next('acknowledged')
    })
    await step('Then its explanation shows over the page', async () => {
      await expect(example.getByRole('note')).toContainText('Accepted by everyone as true.')
    })
    await step('When the guest highlights the sentence', async () => {
      await next('Highlight the sentence')
    })
    await step('Then the sentence is marked', async () => {
      await expect(example.locator('mark')).toContainText('It is a truth universally acknowledged')
    })
    await step('When the guest discusses it with the assistant and agrees to save the thought', async () => {
      await next('Discuss with your assistant')
      await expect(example.getByText('No, it is irony.')).toBeVisible()
      await next('Yes, save it')
    })
    await step('Then the thought is with the book, and the guest can add a book', async () => {
      await expect(example.getByText('Saved with the book')).toBeVisible()
      await expect(example.getByRole('button', { name: 'Add a book' })).toBeVisible()
    })
    await step('When the guest starts again', async () => {
      await next('Start again')
    })
    await step('Then the page is as before', async () => {
      await expect(example.getByText('Try it: tap the underlined word.')).toBeVisible()
      await expect(example.locator('mark')).toHaveCount(0)
    })
  })
})

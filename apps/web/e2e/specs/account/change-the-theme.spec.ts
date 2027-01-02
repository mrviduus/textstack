import { test, expect, openTextStackAgain } from '../../support/test'
import { signedInReader } from '../../support/account'
import { openProfile } from '../../support/telegram'

// The new theme spreads over the screen as a wave. Nothing waits for it: a second tap in the middle works.
test.describe('Theme', () => {
  test('Reader changes the theme, changes it again before the wave ends, and the app keeps the last choice', { tag: ['@story-1'] }, async ({ page, step }) => {
    const theme = (name: string) => page.getByRole('group', { name: 'Theme' }).getByRole('button', { name, exact: true })
    const dark = /(^|\s)dark(\s|$)/
    await step('Given a reader with an account on the profile page, in the light theme', async () => {
      await signedInReader(page)
      await openProfile(page)
      await theme('Light').click()
      await expect(page.locator('html')).not.toHaveClass(dark)
    })
    await step('When the reader chooses the dark theme', async () => {
      await theme('Dark').click()
    })
    await step('Then the app is dark', async () => {
      await expect(page.locator('html')).toHaveClass(dark)
      await expect(theme('Dark')).toHaveAttribute('aria-pressed', 'true')
    })
    await step('When the reader chooses the light theme, and the dark one again at once', async () => {
      await theme('Light').click()
      await theme('Dark').click()
    })
    await step('And closes TextStack and opens it again', async () => {
      page = await openTextStackAgain(page)
    })
    await step('Then the app is dark', async () => {
      await expect(page.locator('html')).toHaveClass(dark)
    })
  })
})

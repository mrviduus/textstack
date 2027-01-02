import { test, expect, openTextStackAgain } from '../../support/test'
import { signedInReader } from '../../support/account'
import { changeThemeInTheMiddle, changeThemeTwoTimesFast, chooseDarkTheme, openThemeChoice, startInLightTheme } from '../../support/theme'

// The new theme spreads over the screen as a wave. Nothing waits for it: a second tap in the middle works.
test.describe('Theme', () => {
  test('Reader changes the theme, changes it again before the wave ends, and the app keeps the last choice', { tag: ['@story-1'] }, async ({ page, step }) => {
    const dark = /(^|\s)dark(\s|$)/
    await step('Given a reader with an account, in the light theme', async () => {
      await signedInReader(page)
      await openThemeChoice(page)
      await startInLightTheme(page)
      await expect(page.locator('html')).not.toHaveClass(dark)
    })
    await step('When the reader chooses the dark theme, and the light one again while the dark one spreads', async () => {
      await changeThemeInTheMiddle(page)
    })
    await step('Then the app is light', async () => {
      // Less than the wave takes: the second tap did not wait for it.
      await expect(page.locator('html')).not.toHaveClass(dark, { timeout: 500 })
    })
    await step('When the reader chooses the dark theme', async () => {
      await chooseDarkTheme(page)
    })
    await step('Then the app is dark', async () => {
      await expect(page.locator('html')).toHaveClass(dark)
    })
    await step('When the reader chooses the light theme, and the dark one again at once', async () => {
      await changeThemeTwoTimesFast(page)
    })
    await step('And closes TextStack and opens it again', async () => {
      page = await openTextStackAgain(page)
    })
    await step('Then the app is dark', async () => {
      await expect(page.locator('html')).toHaveClass(dark)
    })
  })
})

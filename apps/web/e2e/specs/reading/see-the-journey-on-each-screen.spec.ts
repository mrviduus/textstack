import { test } from '../../support/test'
import { expectDemoFits, expectStage } from '../../support/landing'

// Web only: the Android app has no landing page.
test.describe('The journey of a reader on the landing page', () => {
  test('Guest sees the whole phone on each screen, in the light and the dark theme', { tag: ['@story-1', '@web'] }, async ({ page, step }) => {
    await step('Given a guest on a device that asks for reduced motion', async () => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
    })
    await step('When the guest follows the journey in the light theme, on five screen widths', async () => {
      await page.emulateMedia({ colorScheme: 'light' })
      await expectDemoFits(page, [320, 390, 640, 768, 1280])
    })
    await step('Then each text was readable, and nothing moved the page', async () => {
      await expectStage(page, 'Review')
    })
    await step('When the guest does the same in the dark theme', async () => {
      await page.emulateMedia({ colorScheme: 'dark' })
      await expectDemoFits(page, [320, 390, 640, 768, 1280])
    })
    await step('Then each text was readable there too', async () => {
      await expectStage(page, 'Review')
    })
  })
})

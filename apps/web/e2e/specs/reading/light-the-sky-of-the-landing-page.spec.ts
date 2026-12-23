import { test, expect } from '../../support/test'
import { expectSkyDark, expectSkyLitAt, pointAtConstellation } from '../../support/landing'

// Web only: the Android app has no landing page.
test.describe('Landing page', () => {
  test('Guest moves the pointer over the sky, and the stars near it get brighter', { tag: ['@story-1', '@web'] }, async ({ page, step }) => {
    await step('Given a guest on the landing page, away from the sky', async () => {
      await expect(page.getByRole('heading', { level: 1, name: 'Beyond the last page.' })).toBeVisible()
      await expectSkyDark(page)
    })
    let at = { x: 0, y: 0 }
    await step('When the guest moves the pointer to a constellation', async () => {
      at = await pointAtConstellation(page)
    })
    await step('Then its stars and lines get brighter', async () => {
      await expectSkyLitAt(page, at)
    })
    await step('When the pointer leaves the sky', async () => {
      await page.getByRole('banner').hover()
    })
    await step('Then the sky is as before', async () => {
      await expectSkyDark(page)
    })
    await step('When the guest pauses the motion and points at the constellation again', async () => {
      await page.getByRole('button', { name: 'Pause motion' }).click()
      await pointAtConstellation(page)
    })
    await step('Then the sky does not answer', async () => {
      await expectSkyDark(page)
    })
    await step('When the guest resumes the motion, but the device asks for reduced motion', async () => {
      await page.getByRole('button', { name: 'Resume motion' }).click()
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await pointAtConstellation(page)
    })
    await step('Then the sky does not answer', async () => {
      await expectSkyDark(page)
    })
  })
})

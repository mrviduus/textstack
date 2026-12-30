import { test } from '../../support/test'
import { expectGalaxyMoves, expectGalaxyStill, expectLevel, explore } from '../../support/landing'

// Web only: the Android app has no landing page.
test.describe('The galaxy of the landing page', () => {
  test('Guest stops the galaxy, and explores it with no motion', { tag: ['@story-1', '@web'] }, async ({ page, step }) => {
    await step('Given a guest at a galaxy that moves', async () => {
      await expectGalaxyMoves(page)
    })
    await step('When the guest pauses the motion', async () => {
      await explore(page, 'Pause motion')
    })
    await step('Then the galaxy stands still, and a shelf opens', async () => {
      await expectGalaxyStill(page)
      await explore(page, 'Science')
      await expectLevel(page, 'Shelf', 'Science')
      await expectGalaxyStill(page)
    })
    await step('When the guest resumes the motion and scrolls to the end of the page', async () => {
      await explore(page, 'Resume motion')
      await expectGalaxyMoves(page)
      await page.getByRole('contentinfo').scrollIntoViewIfNeeded()
    })
    await step('Then the galaxy stands still while the guest does not see it', async () => {
      await expectGalaxyStill(page)
    })
    await step('When the guest comes back, on a device that asks for reduced motion', async () => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.evaluate(() => scrollTo(0, 0))
    })
    await step('Then the galaxy stands still', async () => {
      await expectGalaxyStill(page)
    })
  })
})

import { test, expect } from '../../support/test'
import { demo, expectStage } from '../../support/landing'

// Web only: the Android app has no landing page.
test.describe('The journey of a reader on the landing page', () => {
  test('Guest watches the journey, and it does not start again by itself', { tag: ['@story-1', '@web'] }, async ({ page, step }) => {
    await page.clock.install()
    await step('Given a guest who scrolls to the phone', async () => {
      await demo(page).getByText('Continue reading').scrollIntoViewIfNeeded()
      await expect(demo(page).getByRole('button', { name: 'Pause' })).toBeVisible()
    })
    await step('When the guest scrolls away', async () => {
      await page.evaluate(() => scrollTo(0, 0))
      await expect(demo(page).getByText('Continue reading')).not.toBeInViewport()
      await page.clock.runFor(60_000)
    })
    await step('Then the demonstration waits', async () => {
      await expectStage(page, 'Read')
    })
    await step('When the guest comes back and watches', async () => {
      await demo(page).getByText('Continue reading').scrollIntoViewIfNeeded()
    })
    await step('Then each stage shows in its turn, and the last one stays', async () => {
      for (const stage of ['Read', 'Understand', 'Discuss', 'Keep', 'Review']) {
        await expect.poll(async () => {
          await page.clock.runFor(500)
          return demo(page).locator('[aria-current=step]').innerText()
        }, { intervals: [20], timeout: 30_000 }).toContain(stage)
      }
      await page.clock.runFor(60_000)
      await expect(demo(page).getByText('The thought stays with you.')).toBeVisible()
      await expect(demo(page).getByRole('button', { name: 'Play', exact: true })).toBeVisible()
    })
    await step('When the guest selects the stage Discuss', async () => {
      await demo(page).getByRole('button', { name: 'Discuss', exact: true }).click()
    })
    await step('Then the phone shows the conversation, and it waits', async () => {
      await page.clock.runFor(60_000)
      await expectStage(page, 'Discuss')
      await expect(demo(page).getByText('Simulated conversation')).toBeVisible()
    })
  })
})

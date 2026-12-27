import { test } from '../../support/test'
import { expectDescription, expectStarsAtRest, expectStarsMove, star } from '../../support/landing'

// Web only: the Android app has no landing page.
test.describe('Landing page', () => {
  test('Guest points at a star of the constellation, and it says what it is', { tag: ['@story-1', '@web'] }, async ({ page, step }) => {
    await step('Given a guest at the constellation of the landing page', async () => {
      await star(page, 'Reflect').scrollIntoViewIfNeeded()
      await expectStarsAtRest(page)
      await expectDescription(page, null)
    })
    await step('When the guest moves the pointer to Discuss', async () => {
      await star(page, 'Discuss').hover()
    })
    await step('Then the star moves to the pointer, and its description shows', async () => {
      await expectStarsMove(page)
      await expectDescription(page, 'Talk a chapter through with Claude or ChatGPT.')
    })
    await step('When the pointer leaves the constellation', async () => {
      await page.getByRole('heading', { name: 'Every book opens a new direction.' }).hover()
    })
    await step('Then the constellation is at rest', async () => {
      await expectStarsAtRest(page)
      await expectDescription(page, null)
    })
    await step('When the guest goes to Learn with the keyboard', async () => {
      await star(page, 'Reflect').focus()
      await page.keyboard.press('Tab')
    })
    await step('Then the description of Learn shows', async () => {
      await expectDescription(page, 'Save a new word with its sentence, then review it.')
    })
    await step('When the device asks for reduced motion, and the guest points at Remember', async () => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await star(page, 'Remember').hover()
    })
    await step('Then its description shows, and no star moves', async () => {
      await expectDescription(page, 'Your conclusions stay with the book.')
      await expectStarsAtRest(page)
    })
  })
})

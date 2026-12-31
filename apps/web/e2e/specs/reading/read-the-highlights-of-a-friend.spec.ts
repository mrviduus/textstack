import { test, expect } from '../../support/test'
import { expectBookInAccount, makeFriends, shareBook, signedInReader } from '../../support/account'
import { backToLibrary, BOOK, expectBookAfterSync, openBook, openLibrary, openNewBook } from '../../support/library'
import { closeWordPopup, expectBookOpen, highlightEditor, highlightSelection, readerOption, selectPassage, wordIn, writeNoteOnHighlight } from '../../support/readingScreen'

// ADR-036 section 5.
test.describe('Reading', () => {
  test('Reader turns on the highlights of a friend in the book that the friend shares', { tag: ['@story-12'] }, async ({ page, secondDevice, step }) => {
    test.slow()
    const vasylPage = secondDevice
    const run = Math.random().toString(36).slice(2, 7)
    const note = `Vasyl likes this ${run}`

    const { vasyl, word } = await step('Given Vasyl with an account on another device marked a passage of a book, with a note', async () => {
      const vasyl = await signedInReader(vasylPage, `Vasyl ${run}`)
      await openNewBook(vasylPage)
      await expectBookOpen(vasylPage)
      const passage = await selectPassage(vasylPage)
      await highlightSelection(vasylPage, 'green')
      await writeNoteOnHighlight(vasylPage, passage, note)
      await backToLibrary(vasylPage)
      await expectBookInAccount(vasyl, BOOK.title)
      return { vasyl, word: passage.word }
    })
    await step('And his friend Anya on this device has the book from him, with Read together', async () => {
      const anya = await signedInReader(page, `Anya ${run}`)
      await makeFriends(anya, vasyl)
      await shareBook(vasyl, BOOK.title, anya, 'together')
      await openLibrary(page)
      await expectBookAfterSync(page, true)
    })
    const tapPassage = async () => {
      const at = await wordIn(page, { left: 0, right: 1, bottom: 1 }, word)
      expect(at, 'the passage of Vasyl on the page').not.toBeNull()
      await page.mouse.click(at!.x, at!.y)
    }
    const theirNote = page.getByText(note)
    const theirHighlights = page.getByRole('switch', { name: `Highlights and notes of ${vasyl.name}` })
    const closeSettings = () => page.getByRole('dialog', { name: 'Reading settings' }).getByRole('button', { name: 'Close' }).click()

    await step('When Anya opens the book', async () => {
      await openBook(page)
      await expectBookOpen(page)
    })
    await step('Then the highlights of Vasyl are off', async () => {
      await readerOption(page, 'Reading settings')
      await expect(theirHighlights).not.toBeChecked()
    })
    await step('When Anya turns them on, and taps the passage', async () => {
      await theirHighlights.click()
      await expect(theirHighlights).toBeChecked()
      await closeSettings()
      await expect(async () => {
        await tapPassage()
        await expect(theirNote).toBeVisible({ timeout: 2_000 })
      }).toPass()
    })
    await step('Then she sees the note of Vasyl, and cannot change it', async () => {
      await expect(page.getByText(`${vasyl.name} marked this`)).toBeVisible()
      await expect(highlightEditor(page)).toHaveCount(0)
    })
    await step('When Anya turns them off', async () => {
      await closeWordPopup(page)
      await readerOption(page, 'Reading settings')
      await theirHighlights.click()
      await expect(theirHighlights).not.toBeChecked()
      await closeSettings()
    })
    await step('Then a tap on the passage does not show the note', async () => {
      await tapPassage()
      await expect(theirNote).toHaveCount(0)
    })
  })
})

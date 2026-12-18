import { test, expect } from '../../support/test'
import { assistantSavesInsight, expectBookInAccount, signedInReader } from '../../support/account'
import { BOOK, backToLibrary, openBookPage, openNewBook, openNote } from '../../support/library'
import { expectBookOpen } from '../../support/readingScreen'

// #1959: the reader writes, edits and deletes an own note. A note of the reader never replaces the assistant's.
test.describe('Discuss a chapter', () => {
  test('Reader writes a note about the whole book, edits it and deletes it, and the note of the assistant stays', { tag: ['@story-5'] }, async ({ page, step }) => {
    await step('Given a reader with a book, and an assistant that saved an insight on the whole book', async () => {
      const reader = await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      await backToLibrary(page)
      await expectBookInAccount(reader, BOOK.title)
      await assistantSavesInsight(reader, BOOK.title, 'A plain life is a rich one.')
    })
    const notes = page.getByRole('tabpanel')
    await step('When the reader writes a note about the whole book on the Notes tab', async () => {
      await openBookPage(page)
      await page.getByRole('tab', { name: 'Notes' }).click()
      await notes.getByRole('button', { name: 'Write a note' }).click()
      await notes.getByRole('textbox', { name: 'Your note' }).fill('Read it slowly.')
      await notes.getByRole('button', { name: 'Save' }).click()
    })
    await step('Then the note shows as the reader’s note next to the note of the assistant', async () => {
      await expect(notes.getByText('Read it slowly.')).toBeVisible()
      await expect(notes.getByText('A plain life is a rich one.')).toBeVisible()
      await expect(notes.getByText('Your note', { exact: true })).toBeVisible()
    })
    await step('When the reader opens the note and edits it', async () => {
      await (await openNote(notes, 'Read it slowly.')).getByRole('button', { name: 'Edit' }).click()
      await notes.getByRole('textbox', { name: 'Your note' }).fill('Read it slowly, one chapter a day.')
      await notes.getByRole('button', { name: 'Save' }).click()
    })
    await step('Then the note has the new text', async () => {
      await expect(notes.getByText('Read it slowly, one chapter a day.')).toBeVisible()
      await expect(notes.getByText('Read it slowly.', { exact: true })).toHaveCount(0)
    })
    await step('When the reader deletes the note and says yes', async () => {
      const own = notes.getByRole('listitem').filter({ hasText: 'one chapter a day' })
      await openNote(notes, 'one chapter a day')
      await own.getByRole('button', { name: 'Delete' }).click()
      await own.getByRole('group', { name: 'Delete this note? You cannot undo this.' }).getByRole('button', { name: 'Delete' }).click()
    })
    await step('Then only the note of the assistant stays', async () => {
      await expect(notes.getByText('one chapter a day')).toHaveCount(0)
      await expect(notes.getByText('A plain life is a rich one.')).toBeVisible()
    })
  })
})

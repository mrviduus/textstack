import { test, expect } from '../../support/test'
import { assistantSavesCheckpoint, expectBookInAccount, signedInReader } from '../../support/account'
import { BOOK, backToLibrary, openBook, openNewBook } from '../../support/library'
import { expectBookOpen, openContents, pageText, turnPage } from '../../support/readingScreen'

// #1956: the reading screen shows the notes of the chapter the reader is in, in the Contents panel, read-only.
test.describe('Discuss a chapter', () => {
  test('Reader reads the notes of the chapter they are in from the Contents panel and keeps their place', { tag: ['@story-5'] }, async ({ page, step }) => {
    await step('Given a reader with a book, and an assistant that saved a checkpoint on its first chapter and one on the whole book', async () => {
      const reader = await signedInReader(page)
      await openNewBook(page)
      await expectBookOpen(page)
      await backToLibrary(page)
      await expectBookInAccount(reader, BOOK.title)
      await assistantSavesCheckpoint(reader, BOOK.title, { topic: 'Why the pond matters', chapter: 0, conclusions: ['It is a mirror.'] })
      await assistantSavesCheckpoint(reader, BOOK.title, { topic: 'What the book is about', conclusions: ['A plain life is a rich one.'] })
    })
    const position = await step('And the reader opens the book again and turns a page', async () => {
      await openBook(page)
      await expectBookOpen(page)
      await turnPage(page)
      return pageText(page)
    })
    const panel = page.getByRole('dialog', { name: 'Contents' })
    await step('When the reader opens the Notes tab of the Contents panel', async () => {
      await openContents(page)
      await panel.getByRole('tab', { name: 'Notes' }).click()
    })
    await step('Then the tab shows the checkpoint of the first chapter, and not the one of the whole book', async () => {
      await expect(panel.getByText('Why the pond matters')).toBeVisible()
      await expect(panel.getByText('What the book is about')).toBeHidden()
    })
    await step('When the reader chooses Whole book', async () => {
      await panel.getByRole('button', { name: 'Whole book' }).click()
    })
    await step('Then the tab shows both checkpoints', async () => {
      await expect(panel.getByText('What the book is about')).toBeVisible()
      await expect(panel.getByText('Why the pond matters')).toBeVisible()
    })
    await step('When the reader closes the panel', async () => {
      await page.keyboard.press('Escape')
      await expect(panel).toBeHidden()
    })
    await step('Then the reading screen shows the same page', async () => {
      await expect.poll(() => pageText(page)).toBe(position)
    })
  })
})

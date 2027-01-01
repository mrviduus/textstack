import { readFile } from 'node:fs/promises'
import { API_URL, test, expect } from '../../support/test'
import { signedInReader } from '../../support/account'
import { addBook, backToLibrary, BOOK_WITH_COVER, bookInLibrary, openBookPage } from '../../support/library'

// A book link (ADR-042): the owner sends it in a chat, and the other person needs no account.
test.describe('Book page', () => {
  test('Reader sends a book in a chat, and a friend with no account downloads it and reads it', { tag: ['@story-21'] }, async ({ page, secondDevice, step }) => {
    const { title, file } = BOOK_WITH_COVER
    const friend = secondDevice
    await step('Given a reader with an account on the page of a book', async () => {
      await signedInReader(page)
      await addBook(page, file)
      await openBookPage(page, title)
    })
    const key = await step('When the reader opens Send to, and sends the link in Telegram', async () => {
      await page.getByRole('button', { name: 'Send to' }).click()
      const telegram = page.getByRole('menuitem', { name: 'Telegram' })
      await expect(telegram).toHaveAttribute('href', /%2Fb%3Fk%3D/)
      return new URL(new URL((await telegram.getAttribute('href'))!).searchParams.get('url')!).searchParams.get('k')!
    })
    await step('Then the chat shows the title and the cover of the book', async () => {
      const preview = await (await page.request.get(`${API_URL}/shared-book/page?k=${key}`)).text()
      expect(preview).toContain('og:title" content="Frankenstein')
      expect(preview).toContain(`shared-book/cover?k=${key}`)
      expect((await page.request.get(`${API_URL}/shared-book/cover?k=${key}`)).headers()['content-type']).toMatch(/^image\//)
    })
    await step('When the friend, with no account, opens the link', async () => {
      // The address that the reader sent: it goes on to the page of the book.
      await friend.goto(`/b?k=${key}`)
      await expect(friend).toHaveURL(new RegExp(`/en/shared/?#${key}$`))
      await expect(friend.getByRole('heading', { name: title })).toBeVisible()
    })
    await step('Then the friend can download the file', async () => {
      const download = friend.waitForEvent('download')
      await friend.getByRole('link', { name: 'Download' }).click()
      expect((await readFile(await (await download).path())).equals(file.buffer)).toBe(true)
    })
    await step('When the friend taps Read', async () => {
      await friend.getByRole('button', { name: 'Read', exact: true }).click()
    })
    await step('Then the book opens, and it is in the library of the friend', async () => {
      await expect(friend).toHaveURL(/\/library\/my\/[^/]+\/read/)
      await expect(friend.getByTitle('Book text')).toBeVisible()
      await backToLibrary(friend)
      await expect(bookInLibrary(friend, title)).toBeVisible()
    })
  })
})

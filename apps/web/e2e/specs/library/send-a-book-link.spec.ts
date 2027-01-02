import { readFile } from 'node:fs/promises'
import { API_URL, test, expect, target } from '../../support/test'
import { signedInReader } from '../../support/account'
import { addBook, backToLibrary, BOOK_WITH_COVER, bookInLibrary, bookOption, openBook } from '../../support/library'

// A book link (ADR-042): the owner sends it in a chat, and the other person needs no account.
test.describe('Book page', () => {
  test('Reader sends a book in a chat, and a friend with no account downloads it and reads it', { tag: ['@story-21'] }, async ({ page, secondDevice, step }) => {
    const { title, file } = BOOK_WITH_COVER
    const friend = secondDevice
    await step('Given a reader with an account and a book in the library', async () => {
      await signedInReader(page)
      await addBook(page, file)
      await openBook(page, title)
      await backToLibrary(page)
    })
    const key = await step('When the reader chooses Share in the menu of the book, and copies the link', async () => {
      const answer = page.waitForResponse(/\/me\/v2\/books\/[^/]+\/link$/)
      await bookOption(page, 'Share')
      // The WebView does not let a test read the clipboard.
      if (target(page) === 'android') return ((await (await answer).json()) as { key: string }).key
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
      await page.locator('[role="menuitem"]:not([aria-disabled])', { hasText: 'Copy link' }).click()
      await expect(page.getByRole('status').filter({ hasText: 'The link is copied' })).toBeVisible()
      return new URL(await page.evaluate(() => navigator.clipboard.readText())).searchParams.get('k')!
    })
    await step('Then the chat shows who sent the book, its title and its cover', async () => {
      // Not page.request: the WebView has no cookies for it. A chat has none too.
      const preview = await (await fetch(`${API_URL}/shared-book/page?k=${key}`)).text()
      expect(preview).toContain(' shared a book with you')
      expect(preview).toContain('og:title" content="Frankenstein')
      expect(preview).toContain(`shared-book/cover?k=${key}`)
      expect((await fetch(`${API_URL}/shared-book/cover?k=${key}`)).headers.get('content-type')).toMatch(/^image\//)
    })
    await step('When the friend, with no account, opens the link', async () => {
      // The address that the reader sent: it goes on to the page of the book.
      await friend.goto(`/b?k=${key}`)
      await expect(friend).toHaveURL(new RegExp(`/en/shared/?#${key}$`))
      await expect(friend.getByText(/ shared this book with you$/)).toBeVisible()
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

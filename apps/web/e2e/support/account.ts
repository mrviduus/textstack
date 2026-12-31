import { request, type Page } from '@playwright/test'
import { API_URL, expect, target } from './test'

/** A reader with an account. Each scenario makes its own: no scenario shares a reader. */
export interface Reader {
  email: string
  password: string
  /** The name on the account. Other readers see it, and the web user menu shows it. */
  name: string
  /** The account's id. */
  id: string
  /** The account's token, for a question to the API about what the account holds. */
  accessToken: string
}

export const newEmail = () => `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@textstack.app`

/**
 * Makes the account through the API, as the Create account form does. The scenario then signs in on the screen. The reader
 * has read the founder's welcome: else it opens over the profile. `welcomed: false`: the scenario of the welcome.
 */
export async function registeredReader(name = 'E2E Reader', welcomed = true): Promise<Reader> {
  const reader = { email: newEmail(), password: 'e2e-password-1', name }
  const api = await request.newContext({ extraHTTPHeaders: { 'X-Client': 'mobile' } })
  const response = await api.post(`${API_URL}/auth/register`, { data: reader })
  expect(response.ok(), `POST /auth/register: ${response.status()}`).toBeTruthy()
  const { accessToken, user } = (await response.json()) as { accessToken: string; user: { id: string } }
  if (welcomed) await ok(api.put(`${API_URL}/me/v2/messages/read`, { headers: { Authorization: `Bearer ${accessToken}` }, data: { through: 1 } }), 'PUT /me/v2/messages/read')
  await api.dispose()
  return { ...reader, id: user.id, accessToken }
}

/** The account that welcomes new readers (`FOUNDER_EMAIL` of the e2e stack). One for all runs: 409 is "it is there". */
export async function founderHasAccount(name: string) {
  const api = await request.newContext({ extraHTTPHeaders: { 'X-Client': 'mobile' } })
  const response = await api.post(`${API_URL}/auth/register`, { data: { email: 'founder@e2e.textstack.app', password: 'e2e-password-1', name } })
  expect([200, 201, 409], `POST /auth/register: ${response.status()}`).toContain(response.status())
  await api.dispose()
}

/** The reader signs in with the form of the app. */
export async function signInOnScreen(page: Page, reader: Reader) {
  if (target(page) === 'android') await page.getByRole('link', { name: 'Profile' }).click()
  await page.getByRole('button', { name: 'Sign in' }).click()
  const dialog = page.getByRole('dialog', { name: 'Sign in' })
  await dialog.getByLabel('Email').fill(reader.email)
  await dialog.getByLabel('Password').fill(reader.password)
  await dialog.getByRole('button', { name: 'Sign in' }).click()
  await expect(dialog).toBeHidden()
  // The screen of a signed-in reader is there: it has no "Sign in" button.
  await expect(page.getByRole('button', { name: 'Sign in' })).toHaveCount(0)
  if (target(page) === 'android') await page.getByRole('link', { name: 'Library' }).click()
}

/** A new reader with an account, signed in on this device. */
export async function signedInReader(page: Page, name?: string): Promise<Reader> {
  const reader = await registeredReader(name)
  await signInOnScreen(page, reader)
  return reader
}

/** The reading positions that the account holds on the server. */
export async function accountReadingPositions(reader: Reader): Promise<unknown[]> {
  const api = await request.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${reader.accessToken}` } })
  const response = await api.get(`${API_URL}/me/v2/reading/changes`)
  expect(response.ok(), `GET /me/v2/reading/changes: ${response.status()}`).toBeTruthy()
  const { items } = (await response.json()) as { items: unknown[] }
  await api.dispose()
  return items
}

/**
 * The two readers become friends through the API: setup for a scenario that needs friends. Story 11
 * (`specs/account/read-together.spec.ts`) goes the way of the screen: discoverable, the request, the accept.
 */
export async function makeFriends(from: Reader, to: Reader) {
  const id = await sendFriendRequest(from, to)
  const b = await asReader(to)
  await ok(b.post(`${API_URL}/me/v2/friend-requests/${id}/decide`, { data: { decision: 'friends' } }), 'POST /me/v2/friend-requests/decide')
  await b.dispose()
}

/**
 * One reader sends another a friend request through the API, on another device: setup for the scenarios of the
 * receiver. The receiver shows on book cards first, as the request needs. Returns the request's id.
 */
export async function sendFriendRequest(from: Reader, to: Reader): Promise<string> {
  const [a, b] = await Promise.all([asReader(from), asReader(to)])
  await ok(b.put(`${API_URL}/me/v2/friends/discoverable`, { data: { discoverable: true } }), 'PUT /me/v2/friends/discoverable')
  const id = crypto.randomUUID()
  await ok(a.put(`${API_URL}/me/v2/friend-requests/${id}`, { data: { toUserId: to.id } }), 'PUT /me/v2/friend-requests')
  await Promise.all([a.dispose(), b.dispose()])
  return id
}

const asReader = (r: Reader) => request.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${r.accessToken}` } })

async function ok(call: Promise<{ ok(): boolean; status(): number }>, what: string) {
  const response = await call
  expect(response.ok(), `${what}: ${response.status()}`).toBeTruthy()
}

/** Waits until the account holds a reading position: the Android app sends it in a sync pass. */
export async function expectReadingPositionInAccount(reader: Reader) {
  await expect.poll(async () => (await accountReadingPositions(reader)).length, { timeout: 60_000 }).toBeGreaterThan(0)
}

/** Waits until the account holds the book that the reader added: the Android app sends it in a sync pass. */
export async function expectBookInAccount(reader: Reader, title: string) {
  const api = await request.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${reader.accessToken}` } })
  await expect.poll(async () => {
    const response = await api.get(`${API_URL}/me/v2/library/changes`)
    return response.ok() ? JSON.stringify(await response.json()) : ''
  }, { timeout: 30_000 }).toContain(title)
  await api.dispose()
}

/** The guest creates an account with the form of the app. The email is new for each scenario. */
export async function createAccountOnScreen(page: Page): Promise<Pick<Reader, 'email' | 'password'>> {
  const reader = { email: newEmail(), password: 'e2e-password-1' }
  // The way to the offer: the profile in the Android app, the menu of the guest on the web.
  if (target(page) === 'android') await page.getByRole('link', { name: /(^| )Profile$/ }).click()
  else await page.getByRole('button', { name: 'Guest' }).click()
  await page.getByText('Create free account').click()
  const dialog = page.getByRole('dialog', { name: 'Create account' })
  await dialog.getByLabel('Email').fill(reader.email)
  await dialog.getByLabel('Password').fill(reader.password)
  // The founder's welcome opens on the profile when the stack has a founder (`founderHasAccount`): close it.
  const welcome = page.getByRole('dialog', { name: 'Welcome!' })
  await page.addLocatorHandler(welcome, () => welcome.getByRole('button', { name: 'Close' }).click())
  await dialog.getByRole('button', { name: 'Create account' }).click()
  await expect(dialog).toBeHidden()
  // The reader is no longer a guest: TextStack no longer offers an account.
  await expect(page.getByText('Create free account')).toHaveCount(0)
  return reader
}

/** The feedback form, the way a reader goes: the Profile tab in the Android app; the account menu on the web. */
export async function openFeedback(page: Page) {
  if (target(page) === 'android') await page.getByRole('link', { name: /(^| )Profile$/ }).click()
  else await page.locator('button.user-menu__trigger').click()
  await page.getByRole('button', { name: 'Send feedback' }).click()
}

/** The reader closes the account: the profile, "Delete account", the word DELETE, the confirmation. */
export async function closeAccountOnScreen(page: Page) {
  if (target(page) === 'android') {
    await page.getByRole('link', { name: /(^| )Profile$/ }).click()
  } else {
    await page.getByRole('button', { name: 'E2E Reader' }).click()
    await page.getByText('Edit profile').click()
  }
  await page.getByRole('button', { name: 'Delete account' }).click()
  const dialog = page.getByRole('dialog', { name: 'Delete your account?' })
  await dialog.getByLabel('Type DELETE to confirm').fill('DELETE')
  await dialog.getByRole('button', { name: 'Delete account' }).click()
  await expect(dialog).toBeHidden()
}

/** The reader fills the sign-in form and sends it. What TextStack answers is the next step's. */
export async function trySignIn(page: Page, reader: Pick<Reader, 'email' | 'password'>) {
  if (target(page) === 'android') await page.getByRole('link', { name: /(^| )Profile$/ }).click()
  await page.getByRole('button', { name: 'Sign in' }).click()
  const dialog = page.getByRole('dialog', { name: 'Sign in' })
  await dialog.getByLabel('Email').fill(reader.email)
  await dialog.getByLabel('Password').fill(reader.password)
  await dialog.getByRole('button', { name: 'Sign in' }).click()
}

/** TextStack refuses the sign-in: the form stays, with a message. */
export async function expectSignInRefused(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Sign in' })
  await expect(dialog.getByText(/invalid email or password/i)).toBeVisible()
}

/** A checkpoint as the assistant saves it over MCP (`save_checkpoint`): a topic and four sections of short texts. */
export interface CheckpointText {
  topic: string
  /** The book's chapter it is about, by its place in the TOC (0: the first); none: the whole book. */
  chapter?: number
  readerThoughts?: string[]
  assistantSuggestions?: string[]
  conclusions?: string[]
  openQuestions?: string[]
}

/**
 * The reader's assistant saves a checkpoint into the book with this title, through the API, as the MCP server does
 * for it. The book must be in the account already (see `expectBookInAccount`).
 */
export async function assistantSavesCheckpoint(reader: Reader, title: string, checkpoint: CheckpointText) {
  const api = await asReader(reader)
  const response = await api.get(`${API_URL}/me/v2/library/changes`)
  expect(response.ok(), `GET /me/v2/library/changes: ${response.status()}`).toBeTruthy()
  const { items } = (await response.json()) as { items: { id: string; title: string }[] }
  const book = items.find((b) => b.title === title)
  expect(book, `the account has no book "${title}"`).toBeTruthy()
  const { chapter, ...text } = checkpoint
  let chapterKey: string | null = null
  if (chapter !== undefined) {
    const { bookId, fileId } = await bookOf(api, title)
    chapterKey = await chapterKeyOf(api, bookId, fileId, chapter)
  }
  await ok(api.post(`${API_URL}/me/v2/books/${book!.id}/checkpoints`, {
    data: {
      operationId: crypto.randomUUID(), language: 'en', readerThoughts: [], assistantSuggestions: [], conclusions: [],
      openQuestions: [], chapterKey, ...text,
    },
  }), 'POST /me/v2/books/checkpoints')
  await api.dispose()
}

/** #1959: an assistant saves an insight on the whole book of the reader's book `title`, as MCP's save_insight does. */
export async function assistantSavesInsight(reader: Reader, title: string, text: string) {
  const api = await asReader(reader)
  const { bookId } = await bookOf(api, title)
  await ok(api.post(`${API_URL}/me/v2/books/${bookId}/insights`, { data: { chapterKey: null, text } }), 'POST /me/v2/books/insights')
  await api.dispose()
}

/** The id of the book with this title in the reader's account, and its file. */
async function bookOf(api: Awaited<ReturnType<typeof asReader>>, title: string) {
  const response = await api.get(`${API_URL}/me/v2/library/changes`)
  expect(response.ok(), `GET /me/v2/library/changes: ${response.status()}`).toBeTruthy()
  const { items } = (await response.json()) as { items: { id: string; title: string; currentFile?: { id: string } | null }[] }
  const book = items.find((b) => b.title === title && b.currentFile)
  expect(book, `the account has no book "${title}" with a file`).toBeTruthy()
  return { bookId: book!.id, fileId: book!.currentFile!.id }
}

/** The key of the book's chapter at this place in its TOC (0: the first), once a reader's open has synced the TOC. */
async function chapterKeyOf(api: Awaited<ReturnType<typeof asReader>>, bookId: string, fileId: string, index: number) {
  let key = ''
  await expect.poll(async () => {
    const r = await api.get(`${API_URL}/me/v2/books/${bookId}/files/${fileId}/chapters`)
    key = r.ok() ? ((await r.json()) as { items: { chapterKey: string }[] }).items[index]?.chapterKey ?? '' : ''
    return key
  }, { message: 'the chapters of the book are known', timeout: 30_000 }).not.toBe('')
  return key
}

/**
 * The reader's assistant highlights these words of the book with this title, with a note, through the API as the MCP
 * server does (`save_my_highlight`): the words only, on the book's second chapter, no place in the text. The book's
 * chapters must be known (the reader opened it once). Returns the highlight's id.
 */
export async function assistantSavesHighlight(reader: Reader, title: string, text: string, note: string): Promise<string> {
  const api = await asReader(reader)
  const { bookId, fileId } = await bookOf(api, title)
  const chapterKey = await chapterKeyOf(api, bookId, fileId, 1)
  const id = crypto.randomUUID()
  await ok(api.put(`${API_URL}/me/v2/annotations/${id}`, {
    data: {
      expectedRevision: null, bookId, fileId, selectedText: text, noteText: note, color: 'green',
      locator: { version: 1, scheme: 'textstack-anchor-v1', value: { chapterKey, prefix: '', exact: text, suffix: '', startOffset: 0, endOffset: text.length, source: 'mcp' } },
    },
  }), 'PUT /me/v2/annotations')
  await api.dispose()
  return id
}

/** The reader's assistant saves flashcards to the book with this title, through the API as the MCP server does (`add_flashcards`). */
export async function assistantSavesFlashcards(reader: Reader, title: string, cards: { question: string; answer: string }[]) {
  const api = await asReader(reader)
  const { bookId } = await bookOf(api, title)
  await ok(api.post(`${API_URL}/me/v2/books/${bookId}/cards`, { data: { operationId: crypto.randomUUID(), cards } }), 'POST /me/v2/books/{id}/cards')
  await api.dispose()
}

/** The owner lets a friend read the book with this title, through the API: the book only, or with the owner's materials (ADR-036). */
export async function shareBook(owner: Reader, title: string, friend: Reader, mode: 'book' | 'together') {
  const api = await asReader(owner)
  const { bookId } = await bookOf(api, title)
  await ok(api.put(`${API_URL}/me/v2/books/${bookId}/grants/${friend.id}`, { data: { mode } }), 'PUT /me/v2/books/{id}/grants')
  await api.dispose()
}

/** Waits until the account keeps the highlight with this id at a place in the text (an `epub-cfi`), its note unchanged. */
export async function expectHighlightPlacedInAccount(reader: Reader, id: string, note: string) {
  const api = await asReader(reader)
  await expect.poll(async () => {
    const r = await api.get(`${API_URL}/me/v2/annotations/changes`)
    expect(r.ok(), `GET /me/v2/annotations/changes: ${r.status()}`).toBeTruthy()
    const { items } = (await r.json()) as { items: { id: string; noteText: string | null; locator: { scheme: string } | null }[] }
    const a = items.find((x) => x.id === id)
    return a && `${a.locator?.scheme} ${a.noteText}`
  }, { message: 'the highlight has a place in the text', timeout: 30_000 }).toBe(`epub-cfi ${note}`)
  await api.dispose()
}

/**
 * #2002: the reader's assistant puts the book with this title on a shelf (a book tag), through the API, as MCP's
 * tag_my_books does. The app has no screen that makes a shelf. The book must be in the account already.
 */
export async function assistantPutsOnShelf(reader: Reader, title: string, shelf: string) {
  const api = await asReader(reader)
  const response = await api.get(`${API_URL}/me/v2/library/changes`)
  expect(response.ok(), `GET /me/v2/library/changes: ${response.status()}`).toBeTruthy()
  const { items } = (await response.json()) as { items: { id: string; title: string; revision: number }[] }
  const book = items.find((b) => b.title === title)
  expect(book, `the account has no book "${title}"`).toBeTruthy()
  await ok(api.patch(`${API_URL}/me/v2/books/${book!.id}`, { data: { expectedRevision: book!.revision, tags: [shelf] } }), 'PATCH /me/v2/books')
  await api.dispose()
}

/**
 * Another device of the reader (or their assistant, `update_my_highlight`) writes a note on the one highlight of the
 * account, through the API. The highlight must be in the account already.
 */
export async function noteWrittenOnAnotherDevice(reader: Reader, note: string) {
  const api = await asReader(reader)
  type Row = { id: string; revision: number; deletedAt: string | null } & Record<'bookId' | 'fileId' | 'selectedText' | 'color' | 'locator', unknown>
  const r = await api.get(`${API_URL}/me/v2/annotations/changes`)
  expect(r.ok(), `GET /me/v2/annotations/changes: ${r.status()}`).toBeTruthy()
  const a = ((await r.json()) as { items: Row[] }).items.find((x) => !x.deletedAt)
  expect(a, 'the account has a highlight').toBeTruthy()
  const { bookId, fileId, selectedText, color, locator } = a!
  await ok(api.put(`${API_URL}/me/v2/annotations/${a!.id}`, { data: { expectedRevision: a!.revision, bookId, fileId, selectedText, color, locator, noteText: note } }), 'PUT /me/v2/annotations')
  await api.dispose()
}

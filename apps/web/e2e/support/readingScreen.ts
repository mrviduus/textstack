import type { Frame, Locator, Page } from '@playwright/test'
import { drag, longPress, screenNodes, showAppAgain, swipe } from './device'
import { expect, target } from './test'
import { BOOK } from './library'

/**
 * The book text is in section frames in a closed shadow root: no role or name reaches it. These helpers read the
 * frames directly. This is the one exception to "find a control by its role and name".
 */
const sectionFrames = (page: Page): Frame[] => page.frames().filter((f) => f.url().startsWith('blob:'))

/** The text of the sections that the reading screen has loaded. */
export async function bookText(page: Page): Promise<string> {
  const texts = await Promise.all(sectionFrames(page).map((f) => f.evaluate(() => document.body?.innerText ?? '').catch(() => '')))
  return texts.join('\n')
}

/** The paragraphs on the page that the reader sees. */
export async function paragraphsOnScreen(page: Page): Promise<string[]> {
  const width = await page.evaluate(() => innerWidth)
  for (const frame of sectionFrames(page)) {
    // A frame can detach while the screen loads a section: skip it.
    const box = await frame.frameElement().then((e) => e.boundingBox()).catch(() => null)
    if (!box) continue
    const texts = await frame.evaluate(({ x, width }) => Array.from(document.querySelectorAll('p'))
      .filter((p) => Array.from(p.getClientRects()).some((r) => r.width > 0 && r.left + x >= 0 && r.left + x < width))
      .map((p) => p.textContent ?? ''), { x: box.x, width }).catch(() => [] as string[])
    if (texts.length) return texts
  }
  return []
}

/** The first paragraph on the page that the reader sees: the reading position, in the reader's terms. */
export const pageText = async (page: Page): Promise<string> => (await paragraphsOnScreen(page))[0] ?? ''

/** The loading scene covers the book until it ends, and it takes the taps. It has no role: it is a picture. */
export const expectNoLoadingScene = (page: Page) => expect(page.locator('.loading-scene')).toHaveCount(0)

export async function expectBookOpen(page: Page) {
  await expect(page.getByText(BOOK.title, { exact: true }).first()).toBeVisible({ timeout: 30_000 })
  await expect.poll(() => bookText(page), { timeout: 30_000 }).toContain(BOOK.firstPage)
  await expectNoLoadingScene(page)
  await expect(page.getByRole('alert')).toHaveCount(0)
}

/** The reading screen is open, with any book. */
export async function expectReadingScreen(page: Page) {
  await expect(page.getByTitle('Book text')).toBeVisible({ timeout: 30_000 })
  await expectNoLoadingScene(page)
}

/** Turns one page and waits for the new page. */
export async function turnPage(page: Page) {
  let before = ''
  await expect.poll(async () => (before = await pageText(page)), { message: 'the page on screen' }).not.toBe('')
  // On the phone the reader taps the right margin of the page. On the web: the arrow key. Both work with the bars hidden.
  if (target(page) === 'android') {
    const [width, height] = await page.evaluate(() => [innerWidth, innerHeight])
    await page.mouse.click(width - 8, height / 2)
  } else await page.keyboard.press('ArrowRight')
  // No text: the section frame is between two layouts. That is not a new page.
  await expect.poll(async () => { const now = await pageText(page); return now !== '' && now !== before }, { message: 'the next page' }).toBe(true)
}

interface WordOnScreen { word: string; x: number; y: number; start: number; end: number }

/**
 * A word of the first paragraph (4 letters or more) in the middle of the screen.
 * `nth`: the second such word (1), the third (2): for a scenario that needs two different words.
 * Two reads in a row must agree, so the layout holds still.
 */
export async function wordOnScreen(page: Page, nth = 0): Promise<WordOnScreen> {
  const width = await page.evaluate(() => innerWidth)
  const read = async (): Promise<WordOnScreen | null> => {
    for (const frame of sectionFrames(page)) {
      const box = await frame.frameElement().then((e) => e.boundingBox()).catch(() => null)
      if (!box) continue
      const found = await frame.evaluate(({ x, width, text, nth }) => {
        let skip = nth
        const p = Array.from(document.querySelectorAll('p')).find((e) => e.textContent?.includes(text))
        const node = p?.firstChild
        // nodeType, not `instanceof Text`: the reader builds its pages from a document of another window, and
        // Android 15's WebView keeps that window's Text on the node (#1703).
        if (node?.nodeType !== Node.TEXT_NODE) return null
        const textNode = node as Text
        for (const m of textNode.data.matchAll(/\p{L}{4,}/gu)) {
          const range = document.createRange()
          range.setStart(textNode, m.index!)
          range.setEnd(textNode, m.index! + m[0].length)
          const b = range.getBoundingClientRect()
          const centre = b.left + b.width / 2 + x
          if (b.width > 0 && centre > width * 0.35 && centre < width * 0.65 && skip-- <= 0) {
            return { word: m[0], x: b.left + b.width / 2, y: b.top + b.height / 2, start: m.index!, end: m.index! + m[0].length }
          }
        }
        return null
      }, { x: box.x, width, text: BOOK.firstPage, nth }).catch(() => null)
      if (found) return { ...found, x: box.x + found.x, y: box.y + found.y }
    }
    return null
  }
  let last = ''
  let word: WordOnScreen | null = null
  try {
    await expect.poll(async () => {
      const before = last
      word = await read()
      last = JSON.stringify(word)
      return word !== null && last === before
    }, { message: 'a word in the middle of the first page' }).toBe(true)
  } catch (e) {
    throw new Error(`${(e as Error).message}\nSeen: ${JSON.stringify(await seen(page, width))}`)
  }
  return word!
}

/** What the reading screen shows when no word is found: for the failure message (#1703, a CI emulator). */
async function seen(page: Page, width: number) {
  return Promise.all(sectionFrames(page).map(async (frame) => ({
    box: await frame.frameElement().then((e) => e.boundingBox()).catch(() => null),
    page: await frame.evaluate((text) => {
      const p = Array.from(document.querySelectorAll('p')).find((e) => e.textContent?.includes(text))
      const first = document.querySelector('p')
      const r = p?.getBoundingClientRect()
      return {
        innerWidth, paragraphs: document.querySelectorAll('p').length, found: !!p, firstChild: p?.firstChild?.nodeName ?? null,
        rect: r ? [Math.round(r.left), Math.round(r.top), Math.round(r.width)] : null, firstText: first?.textContent?.slice(0, 40) ?? null,
        words: p?.firstChild?.nodeType === Node.TEXT_NODE ? Array.from((p.firstChild as Text).data.matchAll(/\p{L}{4,}/gu)).slice(0, 4).map((m) => {
          const range = document.createRange()
          range.setStart(p.firstChild!, m.index!)
          range.setEnd(p.firstChild!, m.index! + m[0].length)
          const b = range.getBoundingClientRect()
          const c = range.getClientRects()[0]
          return [m[0], Math.round(b.left), Math.round(b.width), c ? Math.round(c.left) : null, c ? Math.round(c.width) : null]
        }) : null,
      }
    }, BOOK.firstPage).catch((e: unknown) => String(e).slice(0, 80)),
  }))).then((frames) => ({ width, frames }))
}

/** The reader opens the card of a word by hand: a long press on the phone, a double click on the web (#2128). */
export async function openWordCard(page: Page, word?: WordOnScreen): Promise<string> {
  word ??= await wordOnScreen(page)
  if (target(page) === 'android') await longPressWord(page, word)
  else await page.mouse.dblclick(word.x, word.y)
  await expect(page.getByRole('dialog', { name: word.word })).toBeVisible()
  return word.word
}

/** The reader keeps the word or passage on the card: Save. TextStack keeps it with the translation that the card shows. The card then closes by itself. */
export async function saveFromCard(page: Page) {
  const saved = page.waitForResponse((r) => {
    const request = r.request()
    return request.method() === 'PUT' && r.url().endsWith('/me/v2/vocabulary/words') && /"translation":"[^"]/.test(request.postData() ?? '')
  }, { timeout: 30_000 })
  // Save waits for the translation on the card, so that the word is kept with it.
  await expect(page.locator('.reader-card__translation')).not.toHaveText(/Translating/)
  await page.getByRole('button', { name: 'Save to vocabulary' }).click()
  expect((await saved).ok(), 'the word is saved with its translation').toBeTruthy()
  await expect(page.locator('.reader-card'), 'the card closes by itself after Save').toHaveCount(0)
}

/** The reader selects a word of the book, as a long press or a drag does. */
export async function selectPassage(page: Page): Promise<WordOnScreen> {
  const word = await wordOnScreen(page)
  const done = await Promise.all(sectionFrames(page).map((frame) => frame.evaluate(({ text, start, end }) => {
    const p = Array.from(document.querySelectorAll('p')).find((e) => e.textContent?.includes(text))
    if (!p?.firstChild) return false
    const range = document.createRange()
    range.setStart(p.firstChild, start)
    range.setEnd(p.firstChild, end)
    document.getSelection()!.removeAllRanges()
    document.getSelection()!.addRange(range)
    return true
  }, { text: BOOK.firstPage, start: word.start, end: word.end }).catch(() => false)))
  expect(done.some(Boolean), 'the passage to select').toBe(true)
  return word
}

/**
 * Android: the reader holds a finger on a word of the book, as a person does. Not `selectPassage`: a selection
 * made from a script opens no system text menu, so it cannot show #1854.
 */
export async function longPressWord(page: Page, word?: WordOnScreen): Promise<WordOnScreen> {
  word ??= await wordOnScreen(page)
  const scale = await page.evaluate(() => devicePixelRatio)
  const view = screenNodes().find((n) => n.className === 'android.webkit.WebView')
  if (!view) throw new Error('No WebView on the screen')
  longPress(view.box.x1 + word.x * scale, view.box.y1 + word.y * scale)
  return word
}

/** Android: a finger moves on the book from one point to another, in CSS px. `hold`: how long it rests first, in seconds. */
export async function moveFinger(page: Page, from: { x: number; y: number }, by: { x: number; y: number }, hold = 0.1) {
  const scale = await page.evaluate(() => devicePixelRatio)
  const view = screenNodes().find((n) => n.className === 'android.webkit.WebView')
  if (!view) throw new Error('No WebView on the screen')
  const at = (x: number, y: number) => ({ x: view.box.x1 + x * scale, y: view.box.y1 + y * scale })
  drag(at(from.x, from.y), at(from.x + by.x, from.y + by.y), hold)
}

/** The lowest word (4 letters or more) in this part of the page, in shares of the screen. `only`: this word, where it stands first. */
export async function wordIn(page: Page, part: { left: number; right: number; bottom: number }, only?: string): Promise<WordOnScreen | null> {
  const [width, height] = await page.evaluate(() => [innerWidth, innerHeight])
  let low: WordOnScreen | null = null
  for (const frame of sectionFrames(page)) {
    const box = await frame.frameElement().then((e) => e.boundingBox()).catch(() => null)
    if (!box) continue
    const found = await frame.evaluate(({ left, top, width, height, part, only }) => {
      let best: { word: string; x: number; y: number; start: number; end: number } | null = null
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
        for (const m of node.data.matchAll(/\p{L}{4,}/gu)) {
          const range = document.createRange()
          range.setStart(node, m.index!)
          range.setEnd(node, m.index! + m[0].length)
          const b = range.getBoundingClientRect()
          const x = left + b.left + b.width / 2
          const y = top + b.top + b.height / 2
          if (only && m[0] !== only) continue
          if (x > width * part.left && x < width * part.right && y > 0 && y < height * part.bottom && (!best || (!only && y > best.y))) best = { word: m[0], x, y, start: m.index!, end: m.index! + m[0].length }
        }
      }
      return best
    }, { left: box.x, top: box.y, width, height, part, only }).catch(() => null)
    if (found && (!low || found.y > low.y)) low = found
  }
  return low
}

/** A word in the lowest lines of the page, near its middle: where a card at the bottom of the screen would be. */
export async function lowWordOnScreen(page: Page): Promise<WordOnScreen> {
  const low = await wordIn(page, { left: 0.3, right: 0.6, bottom: 0.95 })
  expect(low?.y ?? 0, 'a word low on the page').toBeGreaterThan(await page.evaluate(() => innerHeight * 0.7))
  return low!
}

/** The reader selects two or three words by hand: on the phone, a long press and a drag of the handle; on the web, a double click and a drag. */
export async function selectAPhrase(page: Page): Promise<string> {
  const word = await wordOnScreen(page)
  if (target(page) === 'android') {
    await longPressWord(page, word)
    await expect(page.getByRole('button', { name: 'Highlight green' })).toBeVisible()
    await moveFinger(page, (await selectedText(page))!.handle, { x: 70, y: 0 })
  } else {
    await page.mouse.click(word.x, word.y)
    await page.mouse.down({ clickCount: 2 })
    await page.mouse.move(word.x + 90, word.y, { steps: 5 })
    await page.mouse.up()
  }
  await expect.poll(async () => (await selectedText(page))?.text.trim() ?? '', { message: 'the selected phrase' }).toMatch(/\S\s+\S/)
  const text = (await selectedText(page))!.text.trim()
  await expect(page.getByRole('dialog', { name: text })).toBeVisible()
  return text
}

/** The selected text of the book, and where its end handle is on the screen (Android draws it under the last letter). */
export async function selectedText(page: Page): Promise<{ text: string; handle: { x: number; y: number } } | null> {
  for (const frame of sectionFrames(page)) {
    const box = await frame.frameElement().then((e) => e.boundingBox()).catch(() => null)
    const end = box && await frame.evaluate(() => {
      const selection = document.getSelection()
      if (!selection?.rangeCount || selection.isCollapsed) return null
      const last = Array.from(selection.getRangeAt(0).getClientRects()).at(-1)!
      return { text: selection.toString(), x: last.right, y: last.bottom }
    }).catch(() => null)
    if (end) return { text: end.text, handle: { x: box.x + end.x + 6, y: box.y + end.y + 10 } }
  }
  return null
}

/** The reader selects one word by hand: a long press on the phone, a double click on the web. Its card opens. */
export async function selectAWord(page: Page) {
  if (target(page) === 'android') await longPressWord(page)
  else {
    const word = await wordOnScreen(page)
    await page.mouse.dblclick(word.x, word.y)
  }
  await expect(page.getByRole('button', { name: 'Highlight green' })).toBeVisible()
}

/** The reader moves the book a little in scrolled mode: a short drag on the phone, the wheel on the web. */
export async function scrollALittle(page: Page) {
  const [w, h] = await page.evaluate(() => [innerWidth, innerHeight])
  if (target(page) === 'android') await moveFinger(page, { x: w * 0.9, y: h * 0.45 }, { x: 0, y: -40 })
  else {
    await page.mouse.move(w / 2, h * 0.4)
    await page.mouse.wheel(0, 20)
  }
  // The page says where the selection is a moment after the scroll stops: longer than that.
  await page.waitForTimeout(500)
}

/** The lines of the selected text on the page, top to bottom, in CSS px of the screen. */
export async function selectedLines(page: Page): Promise<{ left: number; right: number; top: number; bottom: number }[]> {
  for (const frame of sectionFrames(page)) {
    const box = await frame.frameElement().then((e) => e.boundingBox()).catch(() => null)
    const lines = box && await frame.evaluate(() => {
      const selection = document.getSelection()
      if (!selection?.rangeCount || selection.isCollapsed) return null
      return Array.from(selection.getRangeAt(0).getClientRects()).filter((r) => r.width > 1)
        .map((r) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom }))
    }).catch(() => null)
    if (lines) return lines.map((r) => ({ left: r.left + box.x, right: r.right + box.x, top: r.top + box.y, bottom: r.bottom + box.y }))
  }
  return []
}

/**
 * The reader selects some lines of the book by hand: on the phone, a long press and a drag of the end handle; on the
 * web, a drag of the mouse. Where to tap them later: near the edge of the page, and in the gap between two lines.
 */
export async function selectSomeLines(page: Page, down = 90) {
  const width = await page.evaluate(() => innerWidth)
  if (target(page) === 'android') {
    const word = await longPressWord(page)
    await expect(page.getByRole('button', { name: 'Highlight green' })).toBeVisible()
    const { handle } = (await selectedText(page))!
    await moveFinger(page, handle, { x: width - 40 - handle.x, y: down })
    expect((await selectedText(page))!.text.length, 'the selection is longer').toBeGreaterThan(word.word.length)
  } else {
    const word = await wordOnScreen(page)
    await page.mouse.move(word.x, word.y)
    await page.mouse.down()
    await page.mouse.move(word.x + 40, word.y + down, { steps: 8 })
    await page.mouse.up()
    await expect(page.getByRole('button', { name: 'Highlight green' })).toBeVisible()
  }
  const lines = await selectedLines(page)
  expect(lines.length, 'the selected lines').toBeGreaterThan(1)
  const [first, second] = lines
  return {
    nearTheEdge: { x: first.right - 12, y: (first.top + first.bottom) / 2 },
    // Where both lines are selected: beside that, the text of the first line that is not selected is as near.
    betweenTwoLines: { x: (Math.max(second.left, first.left) + Math.min(second.right, first.right)) / 2, y: (first.bottom + second.top) / 2 },
  }
}

/** The left and right edge of the book page on the screen: past them is the next page, which the reader does not see. */
async function pageEdges(page: Page): Promise<{ left: number; right: number }> {
  for (const frame of sectionFrames(page)) {
    const edges = await frame.frameElement().then((e) => e.evaluate((section) => {
      const { left, right } = (section.getRootNode() as ShadowRoot).getElementById('container')!.getBoundingClientRect()
      return { left, right }
    })).catch(() => null)
    if (edges) return edges
  }
  throw new Error('No page of the book on the screen')
}

/** The word (4 letters or more) nearest to the right edge of the page. */
export async function wordAtTheEdge(page: Page): Promise<WordOnScreen> {
  const right = (await pageEdges(page)).right / await page.evaluate(() => innerWidth)
  let word: WordOnScreen | null = null
  for (let left = right - 0.02; !word && left > right - 0.3; left -= 0.02) word = await wordIn(page, { left, right, bottom: 0.8 })
  expect(word, 'a word at the right edge of the page').not.toBeNull()
  return word!
}

/** Two words that stand side by side on one line, near the middle of the page. */
export async function twoWordsSideBySide(page: Page): Promise<[WordOnScreen, WordOnScreen]> {
  const { left, right } = await pageEdges(page)
  for (const frame of sectionFrames(page)) {
    const box = await frame.frameElement().then((e) => e.boundingBox()).catch(() => null)
    const pair = box && await frame.evaluate(({ dx, dy, from, to, low }) => {
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      const at = (node: Text, start: number, word: string) => {
        const range = document.createRange()
        range.setStart(node, start)
        range.setEnd(node, start + word.length)
        const b = range.getBoundingClientRect()
        return { word, start, end: start + word.length, x: dx + b.left + b.width / 2, y: dy + b.top + b.height / 2 }
      }
      for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
        for (const m of node.data.matchAll(/(?<!\p{L})(\p{L}{4,6}) (\p{L}{4,6})(?!\p{L})/gu)) {
          const [a, b] = [at(node, m.index!, m[1]), at(node, m.index! + m[1].length + 1, m[2])]
          if (a.word !== b.word && Math.abs(a.y - b.y) < 2 && a.x > from && b.x < to && a.y > 120 && a.y < low) return [a, b]
        }
      }
      return null
    }, { dx: box.x, dy: box.y, from: left + (right - left) * 0.2, to: right - (right - left) * 0.2, low: await page.evaluate(() => innerHeight * 0.7) }).catch(() => null)
    if (pair) return pair as [WordOnScreen, WordOnScreen]
  }
  throw new Error('No two short words side by side on the page')
}

/** The translations drawn over saved words on the page that the reader sees, and the left and right edge of that page. */
export async function translationsOnThePage(page: Page): Promise<{ text: string; left: number; right: number; top: number; page: { left: number; right: number } }[]> {
  const edges = await pageEdges(page)
  const all = await Promise.all(sectionFrames(page).map((frame) => frame.frameElement().then((e) => e.evaluate((section) =>
    Array.from(section.parentElement!.querySelectorAll('svg text'), (t) => {
      const { left, right, top } = t.getBoundingClientRect()
      return { text: t.textContent!, left, right, top }
    }))).catch(() => [])))
  return all.flat().filter((t) => t.right > edges.left && t.left < edges.right).map((t) => ({ ...t, page: edges }))
}

/** The editor of a highlight, by its note field. */
export const highlightEditor = (page: Page) => page.getByPlaceholder('Add a note...')

/** The reading screen's top bar. A hidden one moves out of the screen. */
export const topBar = (page: Page) => page.locator('.reader-top-bar')

/** The handle of the side menu, on the right edge of a phone. A wide screen has none: its bar has the buttons. */
export const sideHandle = (page: Page) => page.getByRole('button', { name: /^Menu(,|$)/ })

/** What the reader opened over the book: the side menu on a phone, the Contents panel or the settings on a wide screen. */
export const readerPanel = (page: Page) => page.getByRole('dialog', { name: /^(Menu|Contents|Reading settings)$/ })

const isPhone = (page: Page) => page.evaluate(() => matchMedia('(max-width: 640px)').matches)

/** A phone: the reader taps the handle, and the side menu is open. */
export async function openSideMenu(page: Page) {
  await sideHandle(page).click()
  await expect(readerPanel(page)).toBeVisible()
  return readerPanel(page)
}

/** The web run has a wide screen: the scenarios of the side menu make it a phone's. */
export const onAPhone = async (page: Page) => { if (target(page) === 'web') await page.setViewportSize({ width: 393, height: 852 }) }

/** The reader drags from the handle to the left (`open`), or from the left part of the menu to the right. */
export async function dragSideMenu(page: Page, way: 'open' | 'close') {
  const handle = (await page.getByTestId('side-handle').boundingBox())!
  const width = await page.evaluate(() => innerWidth)
  const y = way === 'open' ? handle.y + handle.height / 2 : 400
  const [from, to] = way === 'open' ? [width - 12, width * 0.3] : [width * 0.3, width * 0.9]
  if (target(page) === 'android') {
    const k = await page.evaluate(() => devicePixelRatio)
    return swipe(from * k, y * k, to * k, y * k)
  }
  await page.mouse.move(from, y)
  await page.mouse.down()
  await page.mouse.move(to, y, { steps: 10 })
  await page.mouse.up()
}

export async function closeReaderPanel(page: Page) {
  await readerPanel(page).getByRole('button', { name: /^Close/ }).click()
  await expect(readerPanel(page)).toHaveCount(0)
}

/** The reader opens the settings or the report: in the side menu on a phone, in the ⋯ menu of a wide screen (#2103; a guest's button opens the settings at once). */
export async function readerOption(page: Page, option: 'Reading settings' | 'Report a problem') {
  if (await isPhone(page)) {
    const menu = await openSideMenu(page)
    return menu.getByRole(option === 'Reading settings' ? 'tab' : 'button', { name: option }).click()
  }
  await showReadingBars(page)
  const more = page.getByRole('button', { name: /^(More options|Reading settings)$/ })
  const menu = (await more.getAttribute('aria-haspopup')) === 'menu'
  await more.click()
  if (menu) await page.getByRole('menuitem', { name: option }).click()
}

/**
 * The reader shows the bars of the reading screen: a tap where the hidden top bar was (#1385). The screen's state
 * (`data-bars`), not the top bar in the viewport: a bar that slides away after a page turn is still in the viewport.
 */
export async function showReadingBars(page: Page) {
  const bars = page.locator('main[data-bars]')
  if ((await bars.getAttribute('data-bars')) === 'hidden') await page.mouse.click(await page.evaluate(() => innerWidth / 2), 20)
  await expect(bars).toHaveAttribute('data-bars', 'shown')
  await expect(topBar(page)).toBeInViewport()
}

/**
 * The reader switches the reading screen to scrolled mode in the reading settings (#1936: on every screen).
 */
export async function chooseScrolledMode(page: Page) {
  await readerOption(page, 'Reading settings')
  await page.getByRole('button', { name: 'Scrolled', exact: true }).click()
  await closeReaderPanel(page)
}

/** The reader turns off Translation in the reading settings: a tap on a word explains it. */
export async function turnOffTranslation(page: Page) {
  await readerOption(page, 'Reading settings')
  const translation = page.getByRole('switch', { name: 'Translation', exact: true })
  await translation.click()
  await expect(translation).not.toBeChecked()
  await closeReaderPanel(page)
}

/** Android: the reader drags a finger on the book: `down` reads on, `up` goes back. */
export function scrollBook(direction: 'down' | 'up') {
  const view = screenNodes().find((n) => n.className === 'android.webkit.WebView')
  if (!view) throw new Error('No WebView on the screen')
  const x = (view.box.x1 + view.box.x2) / 2
  const h = view.box.y2 - view.box.y1
  const [from, to] = direction === 'down' ? [0.7, 0.4] : [0.4, 0.7]
  swipe(x, view.box.y1 + h * from, x, view.box.y1 + h * to)
}

/** The reader turns pages until the screen shows what the end of the chapter offers. */
export async function readToTheEndOfTheChapter(page: Page, offer: Locator) {
  await expect(async () => {
    if (await offer.isVisible()) return
    await turnPage(page)
    // The screen learns of the end of the chapter a moment after the page turns: one more turn would pass it.
    await expect(offer).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 80_000, intervals: [0] })
}

/** The reader marks the selected passage. The highlight is drawn when TextStack has kept it. */
export async function highlightSelection(page: Page, colour: 'green' | 'yellow' | 'blue' | 'pink') {
  const kept = page.waitForResponse((r) => r.request().method() === 'PUT' && /\/me\/v2\/annotations\/[0-9a-f-]{36}$/.test(r.url()))
  await page.getByRole('button', { name: `Highlight ${colour}` }).click()
  expect((await kept).ok(), 'the highlight is kept').toBeTruthy()
}

/** The reader writes a note on the selected passage: Note on its card highlights it and opens the note, ready to type. */
export async function writeNoteOnSelection(page: Page, note: string) {
  const kept = target(page) === 'web'
    ? page.waitForResponse((r) => r.request().method() === 'PUT' && /\/me\/v2\/annotations\/[0-9a-f-]{36}$/.test(r.url()) && (r.request().postData() ?? '').includes(note))
    : null
  await page.getByRole('button', { name: 'Write a note' }).click()
  await expect(highlightEditor(page)).toBeFocused()
  await highlightEditor(page).fill(note)
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(highlightEditor(page)).toBeHidden()
  if (kept) expect((await kept).ok(), 'the note is kept').toBeTruthy()
}

/**
 * The reader writes a note on the highlight at this point of the page.
 * The web app sends the note at once: this waits for that write. The Android app keeps the note on the device,
 * and its Highlights page sends what is not sent yet before it reads the list (#1709): no wait here.
 */
export async function writeNoteOnHighlight(page: Page, at: { x: number; y: number }, note: string) {
  const kept = target(page) === 'web'
    ? page.waitForResponse((r) => r.request().method() === 'PUT' && /\/me\/v2\/annotations\/[0-9a-f-]{36}$/.test(r.url()) && (r.request().postData() ?? '').includes(note))
    : null
  await page.mouse.click(at.x, at.y)
  const field = page.getByPlaceholder('Add a note...')
  await field.fill(note)
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(field).toBeHidden()
  if (kept) expect((await kept).ok(), 'the note is kept').toBeTruthy()
}

/**
 * Turns one page, then waits until TextStack has the new reading position: a write that starts after the turn.
 * The web app sends it at once. The Android app keeps it on the device and sends it with the next sync pass.
 */
export async function turnPageAndKeepThePosition(page: Page) {
  await turnPage(page)
  const sent = await page.waitForRequest((r) => r.method() === 'PUT' && /\/me\/v2\/books\/[0-9a-f-]{36}\/reading-state$/.test(r.url()), { timeout: 60_000 })
  expect((await sent.response())?.ok(), 'the reading position is kept').toBeTruthy()
}

/**
 * The reader comes back to a book that stayed open on this device, after they read on another device.
 * The two apps learn of the other device in different ways. The web app learns with its next write: the reader
 * turns a page. The Android app compares times (ADR-019), so a page turn here would be the newest place: it learns
 * with the sync pass that starts when the app shows again.
 */
export async function comeBackToTheBook(page: Page) {
  if (target(page) === 'android') showAppAgain()
  else await turnPage(page)
}

/** The reader closes the card of a word. */
export async function closeWordPopup(page: Page) {
  await page.getByRole('button', { name: 'Close', exact: true }).first().click()
}

/**
 * The reader opens the Contents panel from the bars (a phone: the side menu, which opens on the contents): the panel. #2003: the tab row has no hidden sideways scroll.
 * (A click scrolls a hidden tab into view by itself, so only this check sees one.)
 */
export async function openContents(page: Page) {
  if (await isPhone(page)) return openSideMenu(page)
  await showReadingBars(page)
  await page.getByRole('button', { name: 'Contents' }).click()
  const panel = readerPanel(page)
  await expect(panel).toBeVisible()
  const tabs = panel.getByRole('tablist')
  if (await tabs.count()) expect(await tabs.evaluate((e) => e.scrollWidth <= e.clientWidth), 'every tab shows').toBe(true)
  return panel
}

/** #1936: the reader searches the book: Contents, then its Search tab, then the words. The results. */
export async function searchTheBook(page: Page, words: string) {
  const contents = await openContents(page)
  await contents.getByRole('tab', { name: 'Search' }).click()
  await contents.getByRole('searchbox', { name: 'Search in this book' }).fill(words)
  return contents.getByTestId('v2-search-results')
}

/** The reader opens the list of their highlights: Contents, then its Highlights tab. */
export async function openHighlightsList(page: Page) {
  await openContents(page)
  await page.getByRole('tab', { name: /^Highlights/ }).click()
  return page.getByTestId('v2-highlights-list')
}

/** The file of the book stays on its way until it `arrives` or is `lost` (the connection breaks). */
export async function holdTheBookFile(page: Page): Promise<{ arrives(): void; lost(): void }> {
  let end: (how: 'arrives' | 'lost') => void = () => {}
  const ended = new Promise<'arrives' | 'lost'>((done) => { end = done })
  await page.context().route(/\/me\/v2\/books\/[^/]+\/files\/[^/]+\/content/, async (route) => {
    if (await ended === 'lost') await route.abort()
    else await route.continue()
  })
  return { arrives: () => end('arrives'), lost: () => end('lost') }
}

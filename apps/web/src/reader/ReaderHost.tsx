import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { assistantShown, capabilitiesFor, chapterMap, chapterOfSection, parseAssistant, REVIEW_ASSISTANT_KEY, CHAPTER_TEXT_MS, chapterNotes, createDiscussLocks, createDiscuss, fillBookMeta, runDiscuss, spineIndexOf, syncTocIfMissing, syncApi, tocForServer, type Assistant, type PagePosition, type FileDetails, type MapChapter, type BookWord } from '@textstack/shared'
// Deep imports of packages/reader source: the page and its helpers live there (ADR-032).
import { createOpenTracker, isBookKey, type Take } from '../../../../packages/reader/src/openTracker.mjs'
import { READER_FRAME_PATH } from '../../../../packages/reader/src/framePath.mjs'
import { createDeadlines, openedDeadlineMs, READY_DEADLINE_MS, type Overdue } from '../../../../packages/reader/src/deadlines.mjs'
import { readSelection } from '../../../../packages/reader/src/selection.mjs'
import { readDescribed } from '../../../../packages/reader/src/describe.mjs'
import { DESCRIBE_MS } from '../lib/describeBook'
import { barsOnRelocate, createHostMoves, keyAction, NAV_KEYS, readDir, readKey, readLanded, readLightbox, readRelocate, readTap, takenWithoutBook, type NavKey } from '../../../../packages/reader/src/chrome.mjs'
import { popupStep, readLang, readWord, type Popup, type PopupEvent } from '../../../../packages/reader/src/wordPopup.mjs'
import { savesWords } from '../../../../packages/reader/src/vocabSave.mjs'
import { ttsLang } from '../../../../packages/reader/src/listen.mjs'
import { ReaderPopups, type HighlightEditor } from './popups/ReaderPopups'
import { GROW_MS } from './popups/cardMotion'
import { still } from '../lib/motion'
import { HIGHLIGHT_FILL, isId, noteChange, readHighlightList, readHighlightRemoved, readHighlightTap, type HighlightColor, type HighlightItem } from '../../../../packages/reader/src/highlights.mjs'
import { showsFinishBook } from '../../../../packages/reader/src/finishBook.mjs'
import { FinishBook } from './FinishBook'
import { Companions } from './Companions'
import { useFriendNotes } from './hooks/useFriendNotes'
import { readBookmarkList, type BookmarkList } from '../../../../packages/reader/src/bookmarks.mjs'
import { chapterKey, offersDiscuss, readChapterEnd, readChapterText, type ChapterEnd } from '../../../../packages/reader/src/chapters.mjs'
import { NoteConflicts } from './NoteConflicts'
import { ChapterNote, ChapterNoteSheet, type NoteChapter } from './ChapterNote'
import { ChapterDiscuss, type DiscussState } from './assistant/ChapterDiscuss'
import { BarDiscuss } from './assistant/BarDiscuss'
import { AssistantLogo } from './assistant/AssistantLogo'
import { NO_PLACE_YET, reader } from '../platform/reader'
import { listOAuthGrants } from '../api/oauth'
import { readToc, readTocMessage, tocAround, type TocEntry } from '../../../../packages/reader/src/toc.mjs'
import { parseZoom, readZoom, zoomKey, type Zoom } from '../../../../packages/reader/src/zoom.mjs'
import { createSessionTracker, SESSION_HEARTBEAT_MS, type EndedSession } from '../../../../packages/reader/src/sessionTracker.mjs'
import { useAuth } from '../context/AuthContext'
import { useNativeLanguage } from '../context/NativeLanguageContext'
import { FeedbackDialog } from '../components/FeedbackDialog'
import { ReaderMore } from './ReaderMore'
import { ReaderSide } from './ReaderSide'
import { SideIcon } from './SideIcons'
import { holdReload } from '../lib/lazyPage'
import { AssistantMenu } from '../components/library/AssistantMenu'
import { READER_SHEET } from '../components/library/AssistantPanel'
import { ConnectAssistantDialog } from '../components/library/ConnectAssistantDialog'
import { useOnline } from '../hooks/useOnline'
import { useBookReviews } from '../hooks/useBookReviews'
import { useCheckpoints } from '../components/library/CheckpointItem'
import { trackReadingSessionEnd } from '../lib/analytics'
import { TocDrawer, type TocMarks, type TocProps } from './ReaderToc'
import { PageBar, type Pages } from './PageBar'
import { MarkJump, onBar as placeOnBar, THUMB_PX } from './MarkDots'
import { useMarkDots, type Dot } from './hooks/useMarkDots'
import { useUnseen } from './hooks/useUnseen'
import { usePhone } from '../hooks/usePhone'
import { platform } from '../platform'
import { NO_SEARCH, createSearchRenders, readSearchResults, searchOpened, searchReset, searchStart, searchTake, type Search } from '../../../../packages/reader/src/search.mjs'
import { useImmersiveMode } from './hooks/useImmersiveMode'
import { useKeyboardOverPage } from './hooks/useKeyboardOverPage'
import { useUnderBars, type BarInsets } from './hooks/useUnderBars'
import { TimeLeft, percentText, type TimePlace } from './TimeLeft'
import { useTranslation } from '../hooks/useTranslation'
import { readItem, writeItem } from '../lib/safeLocalStorage'
import { useGlosses, usePageSettings, ReaderSettingsDrawer, type SettingsRows } from './ReaderSettings'
import type { MarkWord } from '../../../../packages/reader/src/wordMarks.mjs'
import type { NoteConflict, ReaderSync, SaveStatus, SyncTarget } from '../lib/readerSync'

/**
 * The V2 reader page (ADR-029) on the web: one host for the dev route (/dev/reader, a picked file) and the
 * production route (/:lang/library/my/:id/read-v2, the V2 file's bytes), #1225. It drives the contract the
 * Android host drives (packages/reader/README.md): ready → openBytes → opened → restore → restored,
 * then store / relocate / word / openLink. Reader data (position, highlights): in localStorage on the dev route
 * (`dev`) only; on the production route on the server, for a book with a `sync` target (#1226:
 * lib/readerSync.ts, a CBZ page position too (`page-name`, #1188); another device's newer place
 * is offered, #1232). The layout is a
 * localStorage setting on both.
 */

/**
 * A book to open: a new object opens it (the same object again does nothing). `bytes` are transferred. `sync`:
 * the server book and file these bytes are; its reader data is restored from and saved to the server.
 */
/** `title`: the library's title, for a file that names none (a saved article's is `original.html`). */
export interface HostBook { bytes: ArrayBuffer; name: string; title?: string; sync?: SyncTarget }
/** The page's `opened` message, as far as hosts read it. */
export interface HostOpenedMessage {
  /** `epub` / `mobi` / `fb2` / `cbz` / `pdf` (a PDF's contents come later, as `toc`). */
  format?: string
  title?: string
  author?: string
  annotatable?: boolean
  /** #1314: a bookmark can be made somewhere in this book. */
  bookmarkable?: boolean
  reflowable?: boolean
  /** #1315: strictly `true` where the page can search the book (not a CBZ or a PDF). */
  searchable?: unknown
  /** Untrusted: read through readLang / ttsVoice only. */
  lang?: unknown
  book: { sha256: string; size: number; name?: string }
}

export type OpenState = 'opening' | 'open' | 'failed'

const storeKey = (sha256: string) => `v2reader:store:${sha256}`
/** The reader's layout, a per-user setting (#1128): paginated unless the reader chose scrolled. */
const FLOW_KEY = 'v2reader:flow'
/** #1930: how long the "Go back" notice stays after a jump, if the reader does nothing. */
const GO_BACK_MS = 12_000
/** #1921: a fixed-layout book's zoom on this device, per book file (zoom.mjs `parseZoom` reads it back). */
const zoomStoreKey = (sha256: string) => `v2reader:zoom:${sha256}`
type Flow = 'paginated' | 'scrolled'
/** The save line per sync status ('saved' shows none). */
const SAVE_MESSAGE = { unsaved: 'v2Reader.unsaved', reopen: 'v2Reader.reopen', noHighlights: 'v2Reader.noHighlights' } as const

/**
 * The page as its own same-origin document (#1219): a no-store shell with a fresh nonce per response and the
 * page code as a cached script (frame.mjs; the dev/preview servers through vite.config.ts, nginx in
 * production). Not srcdoc: that inherits this document's CSP, which refuses the page's scripts.
 */
const FRAME_SRC = READER_FRAME_PATH
/** The share call (#1316), a seam for the host tests. */
export const discussApi = { shareChapter: syncApi.shareChapter }
/** The frame's id: the skip link's target. */
const BOOK_ID = 'v2-reader-book'
/**
 * No `ready` by then: the frame is not the page (a wrong path, an error, the SPA's own index.html nested in
 * it, a refused script). No `opened`/`open-failed` by the open's deadline: the page is stuck on the file. Both
 * said on screen with Retry, since nothing else ever would (#1080 item 3, #1227; the rule: deadlines.mjs). The
 * default suits a local server; a route over the network passes its own.
 */
export { READY_DEADLINE_MS }

/**
 * The open in flight: `name` is unique per open and echoed in `opened`/`open-failed`, so a superseded
 * answer is dropped. `bytes` until the page has been handed them (it may not be `ready` yet).
 */
type Opening = { name: string; originalName: string; title?: string; bytes?: ArrayBuffer; sync?: SyncTarget }
/** #1901: the wait before the automatic finish tries again while the move's place is not saved yet (the page saves 400 ms after a move). */
const AUTO_FINISH_RETRY_MS = 1000

/**
 * The back arrow leaves the reader as the Back key does: one step back in the app's history. So the reader is not
 * left in the history, and Back on the next page does not open the book again. A reader opened by its address has
 * no step back (the router's index in `history.state` is 0): the arrow is then the link itself. A click that opens
 * a new tab is the link too.
 */
function BackLink({ to, label }: { to: string; label: string }) {
  const navigate = useNavigate()
  const stepBack = (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    if (!((window.history.state as { idx?: number } | null)?.idx)) return
    e.preventDefault()
    navigate(-1)
  }
  return (
    <Link to={to} className="reader-top-bar__back" aria-label={label} onClick={stepBack}>
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M19 12H5M12 19l-7-7 7-7" />
      </svg>
    </Link>
  )
}

type HostKeyEvent = Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'altKey' | 'metaKey' | 'repeat' | 'target'>
/**
 * A keydown on the host's own document as a navigation key (#1263), or null. The page's `navKey` takes keys on
 * its document body only; here a focused bar control keeps only the keys it uses itself, so after a click on
 * a bar button the arrows still turn: Space on a button or link, every key in a field. Inside a dialog, Escape only.
 * Escape always (the bars). No
 * Ctrl/Alt/Meta, no Shift+arrow (it extends a selection), as `navKey`.
 */
export function hostNavKey(e: HostKeyEvent): { key: NavKey; shift: boolean; repeat: boolean } | null {
  if (e.ctrlKey || e.altKey || e.metaKey) return null
  const key = (e.key === ' ' ? 'Space' : e.key) as NavKey
  if (!NAV_KEYS.includes(key) || (e.shiftKey && key.startsWith('Arrow'))) return null
  const k = { key, shift: !!e.shiftKey, repeat: !!e.repeat }
  if (key === 'Escape') return k
  const el = e.target instanceof Element ? e.target : null
  // An open dialog (settings, contents) is modal: no key behind it turns the page (#1260 review).
  if (el?.closest('[role="dialog"]')) return null
  if (el?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return null
  if (key === 'Space' && el?.closest('button, a[href], summary, [role="button"]')) return null
  return k
}

/**
 * A `store` from the page, untrusted (the frame renders the book): the message, or the page's `flush()` return value
 * read across the same-origin frame (#1286), which may be any object (a getter, a Proxy). Each field is read once.
 */
export function readStore(m: unknown): { key: string; json: string } | null {
  const o = m as { type?: unknown; key?: unknown; json?: unknown } | null | undefined
  const type = o?.type, key = o?.key, json = o?.json
  return type === 'store' && typeof key === 'string' && typeof json === 'string' ? { key, json } : null
}

/**
 * The page's latest `store` (#1286), read synchronously by calling its `flush()` in the same-origin frame: where
 * a posted `store` comes too late (this document's `pagehide`, the host's unmount). Any failure (no frame, mid
 * navigation, a throw, a malformed answer) is null: today's behaviour, never an exception.
 */
export function pageLastStore(frame: HTMLIFrameElement | null): { key: string; json: string } | null {
  try {
    return readStore((frame?.contentWindow as { __fol?: { flush?: () => unknown } } | null | undefined)?.__fol?.flush?.())
  } catch {
    return null
  }
}

/**
 * An ended reading session (#1313) to the session queue, under an id of its own: a resend is the same session.
 * GA4's session end as the legacy reader sends it: for a signed-in reader (a guest too) only.
 */
function sendSession(e: EndedSession | null, authenticated: boolean) {
  if (!e) return
  const { book, ...session } = e
  reader.queueSession({ ...session, userBookId: book, clientSessionId: crypto.randomUUID() })
  const { durationSeconds, wordsRead, startPercent, endPercent } = session
  // No ids: V2 book ids are not legacy's UserBook ids, which `user_book_id` holds.
  if (authenticated) trackReadingSessionEnd({ durationSeconds, wordsRead, startPercent, endPercent, editionId: null, userBookId: null })
}

interface Props {
  book: HostBook | null
  /** The page took a book (after the open tracker's checks): the dev route records it in its library. */
  onOpened?: (m: HostOpenedMessage, originalName: string) => void
  /** Controls before the reader's own (the dev route's file input). */
  toolbar?: ReactNode
  /** In the states box above the frame (the dev route's library; the production route's load error). */
  children?: ReactNode
  /** The heading until the first open (the prod route clears it on a load error). */
  idleHeading?: string
  /** How long the frame may take to send `ready`. */
  readyDeadlineMs?: number
  /**
   * Retry after a deadline reloads the frame; an open whose bytes already went into the old frame is gone with
   * it, and this asks the route for the book again (a new object). Without it (the dev route) the reader picks again.
   */
  onReload?: () => void
  /** The dev route: reader data in localStorage, the `restore:` line and a stub translation label on a tapped word. */
  dev?: boolean
  /** `opening`: no book on the screen yet; `failed`: an error shows in its place. */
  onOpenState?: (state: OpenState) => void
  /** The top bar's back link (none without it: the dev route). */
  backUrl?: string
  /** #1312: `?highlight=<id>`: the open book jumps to that highlight once the page lists it (drawn). */
  highlightId?: string | null
  /** The jump to `highlightId` was made: the route drops the parameter, so a reload does not jump (and save) again. */
  onHighlightShown?: () => void
  /** `?contents=1` (the book page's Contents): the Contents panel opens once the first book is open, if it has contents. */
  openContents?: boolean
  /** The panel opened for `openContents`: the route drops the parameter, so a reload opens at the book. */
  onContentsShown?: () => void
  /** #1923: `?chapter=toc-<n>` (a chapter on the book page): the book goes to that contents entry once its place is restored. */
  chapter?: string | null
  /** The jump to `chapter` was made (or cannot be): the route drops the parameter. */
  onChapterShown?: () => void
}

/** The bars are 56px high and float over the book. The page's own text margin is 24px (page.mjs). */
const BAR_CLEARANCE = 56 - 24
/** The side arrows (#1911) take 8px + 56px at each edge: the text keeps clear of them. */
const WIDE_SIDE_CLEARANCE = 64 - 24
const NO_INSETS: BarInsets = { top: 0, right: 0, bottom: 0, left: 0 }

/**
 * Where the text keeps clear of (the page's `insets`): the system bars in the Android app, and on a wide screen
 * also the top and bottom bars and the side arrows. On a phone the bars go over the text while they show (owner's
 * choice, #2042: more text, less empty room). The bars come and go, the insets do not: the book never re-lays out under them.
 * The paginated flow only: the scrolled flow's text runs under the bars (carrier.mjs).
 */
export function textInsets(systemBars: BarInsets | null, phone: boolean): BarInsets {
  const bars = systemBars ?? NO_INSETS
  return phone ? bars : {
    top: bars.top + BAR_CLEARANCE, bottom: bars.bottom + BAR_CLEARANCE,
    left: bars.left + WIDE_SIDE_CLEARANCE, right: bars.right + WIDE_SIDE_CLEARANCE,
  }
}

export function ReaderHost({ book, onOpened, toolbar, children, idleHeading = '', readyDeadlineMs = READY_DEADLINE_MS, onReload, onOpenState, dev = false, backUrl, highlightId, onHighlightShown, openContents = false, onContentsShown, chapter, onChapterShown }: Props) {
  const { t } = useTranslation()
  /** The latest `t`, for the message handler (made once). */
  const tRef = useRef(t)
  tRef.current = t
  const frame = useRef<HTMLIFrameElement>(null)
  const ready = useRef(false)
  const opening = useRef<Opening | null>(null)
  /** Which page answer belongs to which open (openTracker.mjs): a book kept on screen, a stale `restored`. */
  const [tracker] = useState(() => createOpenTracker<Opening, HostOpenedMessage>())
  /** The reading session (#1313, sessionTracker.mjs): only a synced book's, sent through the session queue. */
  const [sessions] = useState(createSessionTracker)
  const { isAuthenticated, user, isGuest } = useAuth()
  /** #1316: the account a Discuss runs under (its guard); the ref for the run in flight. */
  const accountId = user?.id ?? null
  const account = useRef(accountId)
  account.current = accountId
  const authenticated = useRef(isAuthenticated)
  authenticated.current = isAuthenticated
  const endSession = (e: EndedSession | null) => sendSession(e, authenticated.current)
  /** #1426: the page's `describe` answers awaited, by request id. */
  const described = useRef(new Map<string, (d: FileDetails | null) => void>())
  /** The open book's details and cover from the page, or null (another open since, no answer in time, an error). */
  const describeOpen = (o: Opening) => new Promise<FileDetails | null>((done) => {
    // Calls run in order in the page: with no open posted since `o`'s, the book it reads is `o`'s.
    if (opening.current !== o || !ready.current) return done(null)
    const id = crypto.randomUUID()
    const finish = (d: FileDetails | null) => { clearTimeout(timer); described.current.delete(id); done(d) }
    const timer = setTimeout(() => finish(null), DESCRIBE_MS)
    described.current.set(id, finish)
    call('describe', [id])
  })
  const opens = useRef(0)
  const lastBook = useRef<HostBook | null>(null)
  const onOpenedRef = useRef(onOpened)
  onOpenedRef.current = onOpened
  const onReloadRef = useRef(onReload)
  onReloadRef.current = onReload
  const onHighlightShownRef = useRef(onHighlightShown)
  onHighlightShownRef.current = onHighlightShown
  /** null: `idleHeading` (nothing opened, or the open was given up); '' after a failed open: no title of another book (#1168). */
  const [heading, setHeading] = useState<string | null>(null)
  const [flow, setFlow] = useState<Flow>(() => (readItem(FLOW_KEY) === 'scrolled' ? 'scrolled' : 'paginated'))
  const flowRef = useRef(flow)
  /** The reading settings (#1260): sent whole on `ready` and on every change; the theme colours the bars. */
  const { settings, update: updateSettings } = usePageSettings()
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  /**
   * #1271: the saved words the page marks (ReaderPopups' vocabulary, in memory) and whether their translations show
   * (the legacy reader's setting). Sent whenever either changes and to every new frame (`ready`): the page keeps them
   * across opens and marks each section as it loads.
   */
  const [glosses, setGlosses] = useGlosses()
  const { translates, setTranslates } = useNativeLanguage()
  const marks = useRef<{ words: MarkWord[]; show: boolean }>({ words: [], show: glosses })
  const sendMarks = () => { if (ready.current) call('markWords', [marks.current.words, marks.current.show]) }
  /** The direction the open book pages in (`opened`, then every `relocate`): the arrow keys follow it. */
  const pageDir = useRef<'ltr' | 'rtl'>('ltr')
  /** `opened.annotatable`: false on a CBZ (images only) and a PDF (no highlights yet): no highlight button (the page refuses it too). */
  const [annotatable, setAnnotatable] = useState(true)
  /** False for a fixed-layout book (CBZ): flow changes nothing there. */
  const [reflowable, setReflowable] = useState(true)
  /** #1921: a fixed-layout book's zoom as the page said it (null: none yet, or a reflowable book); kept per book file. */
  const [zoom, setZoom] = useState<{ zoom: Zoom; percent: number } | null>(null)
  const fixedLayout = useRef(false)
  /** The percent read, of the last relocate shown ('' : none); the current contents entry's title is added where it is drawn. */
  const [status, setStatus] = useState('')
  /** #1930: the reader's page and the book's pages (the bottom bar), null before the page says them. */
  const [pagesNow, setPagesNow] = useState<Pages | null>(null)
  /**
   * #1930: the places a jump left (the reader's own: Contents, a search result, a highlight, the slider, a page typed)
   * and the ones Back left, for the bar's Back and Forward; a fixed layout's by section index, else by CFI. The place
   * shown now, from the last relocate. `goBack`: the "Go back" notice after a jump, with the chapter it left.
   */
  const here = useRef<string | number | null>(null)
  const jumps = useRef<{ back: (string | number)[]; forward: (string | number)[] }>({ back: [], forward: [] })
  const [goBack, setGoBack] = useState<{ chapter: string } | null>(null)
  /**
   * #1933: the jump asked for last, until the page says it landed (`goto-landed`, by its id): only then the place it
   * left goes on Back's list and the notice offers it. A refused target moves nothing and offers nothing.
   */
  const pendingJump = useRef<{
    /** The ids of quick jumps in a row (one way back for all), the last one's target, if one landed, if a relocate came. */
    ids: string[]; from: string | number | null; chapter: string; target: string | number | { fraction: number }; landed: boolean; relocated: boolean
  } | null>(null)
  /** Back's and Forward's lists are a ref (read by the message handler): a change renders the buttons by this. */
  const [, setJumpsShown] = useState(0)
  const chapterNow = useRef('')
  /** The place of the relocate `status` shows, for the time left (#1262). */
  const [timePlace, setTimePlace] = useState<TimePlace | null>(null)
  /** #1915: the open file's chapters with where each starts (the page's `describe`), for the Contents panel's marks. */
  const [chapterStarts, setChapterStarts] = useState<MapChapter[]>([])
  const chapterStartsNow = useRef(chapterStarts)
  chapterStartsNow.current = chapterStarts
  /** #1957: the chapter key of a spine file, for a word the reader saves: null until the chapters are in (never waited for). */
  const chapterOf = (section: number): string | null => chapterOfSection(chapterStartsNow.current, section)
  /** The open the chapters were asked for, so a book with no Contents asks the page once. */
  const chaptersAsked = useRef<Opening | null>(null)
  /**
   * #1915: the furthest place of this open, jumps not counted. ponytail: not the server's frontier (both sync paths
   * would carry it): a reader who went back before this open sees the chapters after that place unread until they get
   * there again; pages turned after a jump make the chapters skipped read.
   */
  const [reached, setReached] = useState<number | null>(null)
  /** #1915: the open's `describe`, until the Contents panel first opens and takes the chapters' starts from it. */
  const marksDescribe = useRef<(() => Promise<FileDetails | null>) | null>(null)
  /** #1915: the reader jumped (a `goTo` of the host's) in this open: a `nav` landing after it reads nothing. */
  const jumped = useRef(false)
  const [restored, setRestored] = useState('')
  const [error, setError] = useState<string | null>(null)
  /** The open failed on the reader's side, not the book's (a part of the page did not load): Retry is offered. */
  const [canRetry, setCanRetry] = useState(false)
  /** A deadline the frame missed (deadlines.mjs); a late answer clears it. */
  const [overdue, setOverdue] = useState<Overdue>(null)
  /** #1204: the open PDF's reader was terminated (a page that never finished): its pages stay blank until Retry reopens it. */
  const [stopped, setStopped] = useState(false)
  const [deadlines] = useState(() => createDeadlines(setOverdue))
  /** The size of the open last handed to the page: its `opened` deadline (said in the message). */
  const openedBytes = useRef(0)
  /** A new value is a new frame (Retry after a deadline). */
  const [frameLoad, setFrameLoad] = useState(0)
  /** The open book's server sync (null: none, or the dev route); one per take, closed (after a last write) on the next. */
  const sync = useRef<ReaderSync | null>(null)
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved')
  /** The production route: the server's highlights have landed, so highlighting is offered (B, #1226). */
  const [highlightsReady, setHighlightsReady] = useState(false)
  /** The open's reading-state read failed: no session; Retry reads again, then restores (no read, no writes). */
  const [readFailed, setReadFailed] = useState(false)
  const retryRead = useRef<(() => void) | null>(null)
  /** Another device's newer place, offered (#1232, ADR-019 `prompt`); the newest one shown until answered or a new open. */
  const [offer, setOffer] = useState<PagePosition | null>(null)
  /**
   * Finish book (#1266): the book's end is on screen (`relocate.atEnd`); the synced book's format and its
   * completion (undefined: no session, or its reading state not read yet: no block; null: not finished).
   */
  const [atEnd, setAtEnd] = useState(false)
  /**
   * #1901: the reader's own turn (a page turn, a swipe, a scroll: `cause` `turn`) brought the last place reported, and
   * the automatic finish was armed in this open. A restore to the end (a book marked unread stays there) and a jump (a
   * followed note, the contents, a search) finish nothing by themselves.
   */
  const lastMoved = useRef(false)
  const autoFinished = useRef(false)
  const [finish, setFinish] = useState<{ format: string; completedAt?: string | null } | null>(null)
  /**
   * Discuss this chapter (#1316): the chapter whose end is on screen (`relocate.chapterEnd`, the page's own test),
   * the server book the open bytes are (null: none, so no Discuss), each chapter's share as far as it got (kept
   * while the book is open: a reader who scrolls away and back finds it), and the shared controller (the page's
   * `chapter-text` answers awaited, one operation id per chapter so a retry replays the first share).
   */
  const [chapterEnd, setChapterEnd] = useState<ChapterEnd | null>(null)
  const [discussBook, setDiscussBook] = useState<{ bookId: string; fileId: string; title: string; author: string | null; language: string | null; sharedBy: string | null } | null>(null)
  const [discussStates, setDiscussStates] = useState<Record<string, DiscussState>>({})
  const [discussLocks] = useState(createDiscussLocks)
  /** What a share can still answer to: the bar's panel is open; the chapter whose end is on screen. */
  const barDiscussOpen = useRef(false)
  const endShown = useRef<string | null>(null)
  const [discuss] = useState(() => createDiscuss({
    askPage: (request, c) => call('chapterText', [request, c.tocIndex, c.section]),
    share: (bookId, body) => discussApi.shareChapter(bookId, body),
    newId: () => crypto.randomUUID(),
    timeoutMs: CHAPTER_TEXT_MS,
  }))
  /**
   * The open book's contents (#1261, toc.mjs) and the reader's place in them; shown only while `reading`. The
   * place is cleared where an open starts, not on `opened`: the page posts a book's first relocate before its
   * `opened`, and a fixed-layout book sends no other until a page turn.
   */
  const [toc, setToc] = useState<TocEntry[]>([])
  const [tocIndex, setTocIndex] = useState<number | null>(null)
  /** The spine section on screen (relocate's `index`): the bar's Discuss matches short highlight quotes in it. */
  const [sectionIndex, setSectionIndex] = useState<number | null>(null)
  const [tocOpen, setTocOpen] = useState(false)
  /** `openContents`, taken once per mount by the first book opened. */
  const contentsOnOpen = useRef(openContents)
  const onContentsShownRef = useRef(onContentsShown)
  onContentsShownRef.current = onContentsShown
  /**
   * #1315: in-book search (search.mjs, one rule for both hosts): the search the page was last asked and whether the open
   * book can be searched (the ref for the message handler, set with the state: an answer may come before the
   * re-render); the drawer, keyed by the open so a new book's starts empty.
   */
  const [search, setSearchState] = useState<Search>(NO_SEARCH)
  const searchRef = useRef<Search>(NO_SEARCH)
  const setSearch = (s: Search) => {
    searchRef.current = s
    setSearchState(s)
  }
  /** Streamed results are put on screen at most once per SEARCH_RENDER_MS (search.mjs): not a render of the whole reader per section. */
  const [renderSearch] = useState(() => createSearchRenders(() => setSearchState(searchRef.current)))
  /** #1936: Ctrl/Cmd+F asked the Contents panel for its Search tab: a new number each time. */
  const [searchAsked, setSearchAsked] = useState(0)
  /** #1936: opens the panel on Search, where the book on screen can be searched; false where it cannot. */
  const openSearchRef = useRef<() => boolean>(() => false)
  openSearchRef.current = () => {
    if (!readingRef.current || !searchRef.current.searchable) return false
    setSearchAsked((n) => n + 1)
    setTocOpen(true)
    return true
  }
  const [searchBook, setSearchBook] = useState(0)
  /**
   * The bars (#1263): hidden 3 s after `opened`, by a page turn (tap, key) and by the reader moving the place
   * (`relocate.moved`, either flow) unless a bar button or the taken offer moved it; a centre tap toggles them,
   * Esc and focus on a bar show them. A new open shows them (its title is the opening state) and they stay up
   * until `opened`. The states box above the frame never hides.
   */
  const [reading, setReadingState] = useState(false)
  const openState: OpenState = overdue || stopped || (error && !reading) ? 'failed' : reading ? 'open' : 'opening'
  const onOpenStateRef = useRef(onOpenState)
  onOpenStateRef.current = onOpenState
  useEffect(() => { onOpenStateRef.current?.(openState) }, [openState])
  /**
   * A book is on screen and no open is in flight: only then do taps and keys turn pages or hide the bars. Set at
   * once with the state: the page's next message may come before the re-render.
   */
  const readingRef = useRef(false)
  const setReading = (v: boolean) => {
    readingRef.current = v
    setReadingState(v)
  }
  /**
   * Desktop (a fine pointer): the bars follow the mouse (a move shows them, 3 s without one hides them, never while the
   * pointer or keyboard focus is on a bar), and a click in the book never turns a page: the side arrows at the screen's edges and the keys do.
   */
  const [mouse] = useState(() => typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches)
  // Keyboard focus only (`:focus-visible`): a bar button keeps the focus a click gave it, and must not pin the bars.
  const onBar = () => [header.current, footer.current].some((b) => b?.matches(':hover') || b?.querySelector(':focus-visible'))
  const { immersiveMode: barsHidden, showBars, hideBars, pointerMoved } = useImmersiveMode(true, !reading, mouse ? onBar : undefined)
  useKeyboardOverPage(frame, !mouse)
  const onMouseMove = () => { if (mouse && readingRef.current && !lightboxRef.current) pointerMoved() }
  const barsHiddenRef = useRef(barsHidden)
  barsHiddenRef.current = barsHidden
  /**
   * The phone layout (#1664). The top bar has icons only, and the chapter under the book's title. The flow switch is
   * in the settings; a selection has its own Highlight. The bottom bar has a progress line and two chevrons.
   */
  const phone = usePhone()
  const phoneRef = useRef(phone)
  phoneRef.current = phone
  // The text keeps clear of the bars (the page's `insets`). The Android app: the book is under the system bars.
  const barInsets = useUnderBars(barsHidden && reading)
  const insets = useMemo(() => textInsets(barInsets, phone), [barInsets, phone])
  const insetsRef = useRef(insets)
  insetsRef.current = insets
  useEffect(() => { if (ready.current) call('insets', [insets]) }, [insets])
  // The Android app: a selection of book text shows only our selection bar, not the system text menu (#1854).
  useEffect(() => {
    platform.systemTextMenu?.(false)
    return () => platform.systemTextMenu?.(true)
  }, [])
  const reflowableRef = useRef(reflowable)
  /** The book fraction of the last relocate: a smaller one is a move back (#1855). */
  const lastFraction = useRef<number | null>(null)
  reflowableRef.current = reflowable
  /** The flow in effect: a fixed-layout book pages whatever the setting. */
  const effectiveFlow = (): Flow => (reflowableRef.current ? flowRef.current : 'paginated')
  /** A bar button's or the taken offer's move: its relocates keep the bars up (chrome.mjs). */
  const [hostMoves] = useState(() => createHostMoves())
  /**
   * The word popup or the selection toolbar (#1269, wordPopup.mjs `popupStep`: one rule for both hosts); the ref for
   * the message handler, set with the state. The book's language (`opened.lang`), `en` when it says none.
   */
  const [popup, setPopupState] = useState<Popup | null>(null)
  // #1957: a word card opened: the chapters, asked of the page once per open, are in by the time the reader taps Save.
  useEffect(() => {
    const open = opening.current
    if (!popup || !open || chapterStartsNow.current.length || chaptersAsked.current === open) return
    chaptersAsked.current = open
    void describeOpen(open).then((d) => {
      if (d && opening.current === open && !chapterStartsNow.current.length) setChapterStarts(tocForServer(d.toc))
    })
  }, [popup])
  const popupRef = useRef<Popup | null>(null)
  /** The word of the card left its place: that card fades away, any other one goes back into its word. */
  const wordGone = useRef(false)
  const setPopup = (p: Popup | null, gone = !p) => {
    wordGone.current = gone
    // The highlight editor closing, whatever closes it: its changed draft is written (#1312 review).
    const was = popupRef.current
    if (was?.kind === 'highlight' && !(p?.kind === 'highlight' && p.id === was.id)) flushDraft()
    popupRef.current = p
    setPopupState(p)
  }
  /**
   * #1265: the page shows an image full screen (its `lightbox` message): no key of this document turns, Escape closes it.
   * #1267: the bars and the states box are `inert` meanwhile, so Tab out of the page's dialog never lands on hidden bars.
   * The ref for the message handler, set with the state.
   */
  const lightboxRef = useRef(false)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const setLightbox = (v: boolean) => {
    lightboxRef.current = v
    setLightboxOpen(v)
  }
  const [bookLanguage, setBookLanguage] = useState('en')
  /** #1271: the language whose saved words are marked: the one words are saved under, none where it does not read (savesWords). */
  const [marksLanguage, setMarksLanguage] = useState<string | null>(null)
  /** #1272: the language Listen speaks the open book in (`opened.lang` as written, else `en`); null: no Listen. */
  const [ttsLanguage, setTtsLanguage] = useState<string | null>(null)
  /** The server book a tapped word is saved with (#1270): the production route's, when the bytes are its file's. */
  const [vocabBook, setVocabBook] = useState<{ id: string; title: string } | null>(null)
  /**
   * #1312: the open book's drawn highlights (the page's `highlight-list`, for the book taken last), the notes the dev
   * route keeps in memory (the production route's are the session's), a counter that re-renders after a note edit,
   * and the deep link's highlight still to jump to (once per open).
   */
  const [highlightList, setHighlightList] = useState<HighlightItem[]>([])
  /** The dots of the progress bar (`useMarkDots`, below), for the message handler; the book they are for, once its place is restored. */
  const markDots = useRef<ReturnType<typeof useMarkDots> | null>(null)
  const [marksBook, setMarksBook] = useState<string | null>(null)
  /** #1314: the open book's bookmarks, the one on screen and whether one can be made here (the page's `bookmark-list`); null until it comes. */
  const [bookmarks, setBookmarks] = useState<BookmarkList | null>(null)
  /** `opened.bookmarkable`: a bookmark can be made somewhere in the open book (#1350: a PDF, a CBZ, a pre-paginated EPUB too, by page). */
  const [bookmarkable, setBookmarkable] = useState(false)
  const openedSha = useRef<string | null>(null)
  const devNotes = useRef(new Map<string, string | null>())
  const [, setNotesSeen] = useState(0)
  /** #2126: notes the reader typed that another device's change stopped: they decide. */
  const [noteConflicts, setNoteConflicts] = useState<NoteConflict[]>([])
  const pendingHighlight = useRef<string | null>(null)
  /**
   * #1923: the contents entry a book-page link asked for (`toc-<n>`), until the place is restored (a jump before it
   * would be undone) and the entry is known (a PDF's outline comes after `opened`).
   */
  const pendingChapter = useRef<{ index: number; restored: boolean } | null>(null)
  const tocNow = useRef<TocEntry[]>([])
  const onChapterShownRef = useRef(onChapterShown)
  onChapterShownRef.current = onChapterShown
  const dropChapter = () => {
    pendingChapter.current = null
    onChapterShownRef.current?.()
  }
  const chapterJump = () => {
    const want = pendingChapter.current
    if (!want?.restored) return
    const entry = tocNow.current.find((e) => e.index === want.index)
    // Contents with no such entry (a PDF's come after `opened`: none yet, wait): the link goes, no move.
    if (!entry) return tocNow.current.length ? dropChapter() : undefined
    dropChapter()
    goToc(entry)
  }
  /**
   * #1312 review: the open highlight editor's draft (lifted here from the popup), the note it opened with and the session
   * of its book. Written by `flushDraft` whatever closes the editor: another popup, a tap in the book, a new open, leaving
   * the route (before the session's close), the tab hidden or closed (before the keepalive writes).
   */
  const editorDraft = useRef<{ id: string; text: string; from: string | null; session: ReaderSync | null } | null>(null)
  /** Note was pressed on a selection: the next `highlighted` opens its editor; then the highlight whose field takes the focus. */
  /** Note on a selection was tapped: where the selection is, until its highlight is made. */
  const noteAsked = useRef<{ x: number; y: number; w: number; h: number } | null>(null)
  const writingNote = useRef<string | null>(null)
  const writeNote = (id: string, note: string | null, session: ReaderSync | null, from: string | null) => {
    if (dev) devNotes.current.set(id, note)
    else session?.setNote(id, note, from)
    setNotesSeen((n) => n + 1)
  }
  /**
   * `keep`: the editor stays open (the tab hidden or closing, maybe kept): what was written becomes its baseline, so a
   * later Save (or Cancel, back to the note at opening) is compared with it, never with the note it opened with.
   */
  function flushDraft(keep = false) {
    const d = editorDraft.current
    editorDraft.current = null
    const note = d && noteChange(d.text, d.from)
    if (d && note !== undefined) writeNote(d.id, note, d.session, d.from)
    // One the server holds as deleted (elsewhere) leaves the page (#1312 review); the note waits for the reader (#2126).
    if (d && note !== undefined && d.session?.deleted(d.id)) call('removeHighlight', [d.id])
    if (d && keep) editorDraft.current = { ...d, from: note === undefined ? d.from : note }
  }
  const main = useRef<HTMLElement>(null)
  const header = useRef<HTMLElement>(null)
  const footer = useRef<HTMLElement>(null)

  const call = (name: string, args: unknown[] = [], transfer: Transferable[] = []) =>
    frame.current?.contentWindow?.postMessage({ call: name, args }, location.origin, transfer)
  /**
   * A navigation key (chrome.mjs: forwarded by the page, or this document's own through navKey): one press, one
   * turn (a held key's repeats are dropped); 'bars' shows the bars. True: the key was the reader's.
   */
  const onNavKey = (k: ReturnType<typeof readKey>, inPopup = false) => {
    if (!k) return false
    // #1265: the lightbox is open (focus left the frame): Escape closes it, no other key turns behind it.
    if (lightboxRef.current) {
      if (k.key === 'Escape') call('closeLightbox')
      return true
    }
    // #1269: Escape with a popup open closes it and does nothing else (focus inside the word popup: its own keys).
    if (k.key === 'Escape' && popupRef.current) {
      if (!inPopup) closePopup(popupRef.current.kind === 'selection')
      return true
    }
    if (k.repeat) return true
    const action = keyAction({ ...k, dir: pageDir.current })
    if (action === 'bars') showBars()
    else if (action && readingRef.current) {
      call(action)
      hideBars()
    }
    return !!action
  }
  /** A side arrow (#1911): a turn as a key's, not a bar's: the bars hide. */
  const sideTurn = (name: 'prev' | 'next') => {
    if (!readingRef.current) return
    call(name)
    hideBars()
  }
  /** A bar button or the taken offer moving the book: the bars stay; on a phone a jump hides them (#2042: its place can be the first line). */
  const hostMove = (name: string, args: unknown[] = []) => {
    hostMoves.start()
    if (name === 'goTo') jumped.current = true
    call(name, args)
    if (name === 'goTo' && phoneRef.current) hideBars()
  }
  /** A tap, word or selection from the page (validated): what is open, and what the tap zones do (`popupStep`). */
  const onPopupEvent = (e: PopupEvent) => {
    // Desktop: no tap zones (scrolled flow has none), and the mouse, not a click, shows the bars.
    const { popup: next, turn } = popupStep(popupRef.current, e, { width: frame.current?.clientWidth, flow: mouse && e.type !== 'moved' ? 'scrolled' : effectiveFlow(), dir: pageDir.current })
    const opens = next && !popupRef.current
    setPopup(next, e.type === 'moved' || turn === 'prev' || turn === 'next')
    // #2042: on a phone the bars go over the text: a card that opens clears the first line of them. One that stays
    // open (the same selection sent again, a move) leaves the bars as they are.
    if (opens && phoneRef.current) hideBars()
    if (turn === 'toggle' && mouse) return
    if (turn === 'toggle') return barsHiddenRef.current ? showBars() : hideBars()
    if (!turn) return
    call(turn)
    hideBars()
  }
  /**
   * What the reader typed in the search drawer ('' clears): a new search under the next id, which ends the one running
   * in the page; with no query the page removes the hits it drew.
   */
  const askSearch = (raw: string) => {
    const next = searchStart(searchRef.current, raw)
    setSearch(next)
    call('search', [next.query || null, next.id])
  }
  /** The popups' close; `selectionDone`: the page's selection goes too, and the toolbar if it is still what is open. */
  const closePopup = (selectionDone: boolean) => {
    if (!selectionDone) return setPopup(null, wordGone.current)
    call('clearSelection')
    if (popupRef.current?.kind === 'selection') setPopup(null, wordGone.current)
  }
  /**
   * A `store` from the page (readStore's): the dev route keeps it in localStorage; the production route returns the
   * payload for the synced book (a store for another book is a previous open's, dropped).
   */
  const storeFor = (m: { key: string; json: string } | null) => {
    if (!m) return undefined
    if (dev) return void writeItem(storeKey(m.key), m.json)
    return sync.current && m.key === sync.current.target.sha256 ? m.json : undefined
  }
  const flushOpen = () => {
    const o = opening.current
    if (!ready.current || !o?.bytes) return
    openedBytes.current = o.bytes.byteLength
    deadlines.waitOpened(o.bytes.byteLength)
    // The server's format for the file (a clip is 'html', which the page never guesses from bytes); none: the page sniffs.
    call('openBytes', [o.bytes, o.name, o.sync?.format ?? null], [o.bytes])
    o.bytes = undefined
  }

  useEffect(() => {
    // The same object again (a re-render, StrictMode's second run) is not a new open: its bytes may be gone.
    if (!book || book === lastBook.current) return
    lastBook.current = book
    endSession(sessions.open(Date.now()))
    // Nothing of the previous book may stay on screen beside this one's answer (or its error).
    setError(null)
    setStopped(false)
    setOffer(null)
    setHeading(t('v2Reader.opening', { name: book.name }))
    setStatus('')
    setTocIndex(null)
    setSectionIndex(null)
    setTocOpen(false)
    noteAsked.current = null
    // The previous book's search ends with it: its hits go from the page (still showing that book if this open fails).
    setSearchBook((n) => n + 1)
    if (searchRef.current.query) call('search', [null])
    setSearch(searchReset(searchRef.current))
    setPopup(null)
    setRestored('')
    setAtEnd(false)
    lastMoved.current = false
    autoFinished.current = false
    // #1316 review: nothing of the previous book's Discuss outlives the start of an open (the guard already holds
    // the new one): its chapter end, the server book its share would name, its shares and operation ids.
    setChapterEnd(null)
    setDiscussBook(null)
    setChapterStarts([])
    setReached(null)
    jumped.current = false
    marksDescribe.current = null
    setDiscussStates({})
    discuss.reset()
    discussLocks.reset()
    setHighlightList([])
    setBookmarks(null)
    openedSha.current = null
    // #1921: the next book's zoom comes with its `opened`.
    fixedLayout.current = false
    setZoom(null)
    // #1930: the jumps and the pages were the previous book's.
    here.current = null
    jumps.current = { back: [], forward: [] }
    pendingJump.current = null
    setGoBack(null)
    setPagesNow(null)
    pendingHighlight.current = highlightId ?? null
    const chapterIndex = /^toc-(\d+)$/.exec(chapter ?? '')?.[1]
    pendingChapter.current = chapterIndex ? { index: Number(chapterIndex), restored: false } : null
    if (chapter && !chapterIndex) onChapterShown?.()
    // The previous book's session stays until `takeOpened`: no Finish block (and no click finishing that book)
    // from a relocate of it still on its way.
    setFinish(null)
    // The opening state is the top bar's title: shown, and kept up until `opened`.
    setReading(false)
    showBars()
    opening.current = { name: `${++opens.current}/${book.name}`, originalName: book.name, title: book.title, bytes: book.bytes, sync: book.sync }
    tracker.open(opening.current.name, opening.current)
    flushOpen()
  }, [book])

  useEffect(() => {
    deadlines.waitReady(readyDeadlineMs)
    return () => deadlines.dispose()
  }, [frameLoad])

  /** Retry after a deadline: a fresh frame; an open whose bytes the old one took is asked for again (`onReload`). */
  const reloadFrame = () => {
    ready.current = false
    setStopped(false)
    // #1265: the old frame's lightbox went with it, unannounced.
    setLightbox(false)
    // A fresh frame has no book on screen.
    setReading(false)
    setAtEnd(false)
    lastMoved.current = false
    autoFinished.current = false
    setChapterEnd(null)
    setPopup(null)
    showBars()
    const o = opening.current
    if (o && !o.bytes) {
      opening.current = null
      setHeading(null)
      setStatus('')
      onReloadRef.current?.()
    }
    setFrameLoad((n) => n + 1)
  }

  useEffect(() => {
    /** The page's book is `take.open`'s (openTracker.mjs: the open in flight, or a book the page kept on screen). */
    const takeOpened = ({ open: current, opened: m }: Take<Opening, HostOpenedMessage>) => {
      opening.current = current
      // The previous take's last writes go out; a later open of the same book reads after them (readerSync), another never waits.
      flushDraft()
      void holdReload(sync.current?.close())
      sync.current = null
      retryRead.current = null
      setSaveStatus('saved')
      setHighlightsReady(false)
      setNoteConflicts([])
      setReadFailed(false)
      // Not `atEnd`: cleared where the open started; this book's first relocate (its end, for a book one screen
      // long) comes before its `opened` and must stand.
      setFinish(null)
      // The previous book's list goes; this one's comes with its `restored`.
      openedSha.current = m.book.sha256
      setMarksBook(null)
      setHighlightList([])
      setBookmarks(null)
      setBookmarkable(m.bookmarkable === true)
      devNotes.current = new Map()
      const target = current.sync
      // #1923: the link's entry is the server file's: bytes that are not that file (an older copy on the device) go
      // nowhere by it. A book with no server file (the dev route) takes it as is.
      if (pendingChapter.current && target && target.sha256.toLowerCase() !== m.book.sha256) dropChapter()
      let details: Promise<FileDetails | null> | null = null
      const describe = () => (details ??= describeOpen(current))
      // #1915: asked when the Contents panel first opens (the page's work: the cover, each entry's href).
      marksDescribe.current = describe
      // Bytes that are not the server file's record no session either (below: nothing of that book's is saved).
      endSession(sessions.bind(!dev && target && target.sha256.toLowerCase() === m.book.sha256 ? target.bookId : null, Date.now()))
      // A language that does not read (`deu`) saves nothing: the fallback `en` would file its words under English cards.
      setVocabBook(!dev && target && target.sha256.toLowerCase() === m.book.sha256 && savesWords(m) ? { id: target.bookId, title: m.title || current.title || current.originalName } : null)
      // #1316: a chapter is shared only from the server's own file (its text is what the share says it is).
      setDiscussBook(!dev && target && target.sha256.toLowerCase() === m.book.sha256
        ? { bookId: target.bookId, fileId: target.fileId, title: m.title || current.title || current.originalName, author: typeof m.author === 'string' && m.author ? m.author : null, language: readLang(m), sharedBy: target.sharedBy ?? null }
        : null)
      setDiscussStates({})
      discuss.reset()
      discussLocks.reset()
      if (dev) call('restore', [readItem(storeKey(m.book.sha256))])
      else if (!target) call('restore', [null])
      else if (target.sha256.toLowerCase() !== m.book.sha256) {
        // Bytes that are not the server file's: nothing of that book's data is theirs, and nothing is saved.
        console.warn(`[v2] opened bytes ${m.book.sha256} are not file ${target.fileId}: not synced`)
        setSaveStatus('unsaved')
        call('restore', [null])
      } else {
        const s = reader.createSync(target, {
          onStatus: (s) => { setSaveStatus(s); markDots.current?.saved() },
          account: account.current,
          onNoteConflicts: setNoteConflicts,
          // Drawn without moving the reader; highlighting is offered from now on.
          onHighlights: (list) => {
            setHighlightsReady(true)
            // Always, an empty list too (#1314): the page was told more annotations follow the restore, and makes no
            // bookmark until this call has placed them (its `bookmark-list` then says `can`).
            call('addHighlights', [list])
          },
          // #1350: a page-based book (PDF, CBZ) takes no highlights but bookmarks: its annotations are pulled too.
          highlights: m.annotatable !== false || m.bookmarkable === true,
          bookmarksOnly: m.annotatable === false,
          // A later offer replaces the one shown (the newest place).
          onNewerPlace: setOffer,
          // Every server state the session takes: a reset elsewhere brings the button back.
          onCompleted: (completedAt) => {
            if (sync.current === s) setFinish((f) => (f?.completedAt === completedAt ? f : { format: target.format, completedAt }))
          },
        })
        sync.current = s
        // Only while this take is the open one: a later take closed `s`, and its answers are none of this book's.
        const read = () => {
          setReadFailed(false)
          s.restore().then((json) => {
            if (sync.current !== s || json === null) return
            // `true`: the book's annotations follow by `addHighlights` (#1314: no bookmark before them).
            call('restore', [json, true])
            void s.loadHighlights()
          }, (e: unknown) => {
            console.warn('[v2] reading state not read:', e)
            if (sync.current === s) setReadFailed(true)
          })
        }
        retryRead.current = read
        read()
        // #1426: a book uploaded before the page read files gets its details, once; ADR-033 P3: a file the server has
        // no TOC for gets the page's. Beside the open, never in its way; one `describe` serves both (and the marks).
        if (authenticated.current && navigator.onLine) {
          void fillBookMeta(m.book.sha256, describe)
          void syncTocIfMissing(target.bookId, target.fileId, async () => (await describe())?.toc, target.hasToc)
        }
      }
      setAnnotatable(m.annotatable !== false)
      setReflowable(m.reflowable !== false)
      // #1921: a fixed-layout book opens at the zoom the reader left it at (this device), else the whole page.
      fixedLayout.current = m.reflowable === false
      setZoom(null)
      if (fixedLayout.current) call('zoom', [parseZoom(readItem(zoomStoreKey(m.book.sha256))) ?? 'fit-page'])
      setSearch(searchOpened(searchRef.current, m))
      // Untrusted: only what readToc takes. Its place came with the relocate before this message.
      const entries = readToc(m)
      setToc(entries)
      tocNow.current = entries
      if (contentsOnOpen.current && entries.length) {
        setTocOpen(true)
        onContentsShownRef.current?.()
      }
      // #1557: a PDF's contents come after `opened`, as `toc`: the request waits for them.
      if (m.format !== 'pdf' || entries.length) contentsOnOpen.current = false
      setBookLanguage(readLang(m) ?? 'en')
      setMarksLanguage(savesWords(m) ? readLang(m) ?? 'en' : null)
      setTtsLanguage(ttsLang(m.lang, 'en'))
      setPopup(null)
      setReading(true)
      // Untrusted (the page renders the book): only what readDir takes; none is left to right.
      pageDir.current = readDir(m) ?? 'ltr'
      setHeading([m.title || current.title || current.originalName, m.author].filter(Boolean).join(' — '))
      onOpenedRef.current?.(m, current.originalName)
    }
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.origin !== location.origin || typeof e.data !== 'string') return
      let m: any
      try { m = JSON.parse(e.data) } catch { return }
      // No book on screen (loading, opening, a fresh frame): a tap, key, word or selection does nothing.
      if (!readingRef.current && !takenWithoutBook(m?.type)) return
      switch (m?.type) {
        case 'ready':
          deadlines.ready()
          // A fresh frame shows no image.
          setLightbox(false)
          // The stored layout before the first open: messages arrive in order, and a setting is not a switch.
          call('flow', [flowRef.current])
          call('settings', [settingsRef.current])
          call('insets', [insetsRef.current])
          // #1267: the lightbox's words in the reader's language (README, `labels`): the page has no i18n.
          call('labels', [{ image: tRef.current('v2Reader.lightboxImage'), close: tRef.current('v2Reader.lightboxClose') }])
          ready.current = true
          // A fresh frame holds no words: sent only when there are some.
          if (marks.current.words.length) sendMarks()
          flushOpen()
          return
        case 'opened': {
          const take = tracker.opened(m)
          if (!take) return
          lastFraction.current = null
          deadlines.answered()
          takeOpened(take)
          return
        }
        case 'book-stopped':
          // #1204: only for the book on screen; Retry (a fresh frame) opens it again.
          if (isBookKey(m?.key, openedSha.current)) setStopped(true)
          return
        case 'toc': {
          // #1557: a PDF's outline, after its `opened`. Untrusted: only what readTocMessage takes, for the book on screen.
          const u = readTocMessage(m, openedSha.current)
          if (!u) return
          setToc(u.toc)
          tocNow.current = u.toc
          setTocIndex(u.tocIndex)
          chapterJump()
          // `openContents` for a PDF (#1557): its contents are here now.
          if (contentsOnOpen.current && u.toc.length) {
            setTocOpen(true)
            onContentsShownRef.current?.()
          }
          contentsOnOpen.current = false
          return
        }
        case 'open-failed': {
          const f = tracker.failed(m.name)
          if (!f) return
          deadlines.answered()
          // Not the title of the book before it (#1168, #1080 item 6): the alert names the file.
          setHeading('')
          setError(t('v2Reader.cannotOpen', { name: f.failed.originalName, error: String(m.error) }))
          // The old book may still post a relocate until the page takes up this open (bytes read +
          // messages in flight); a failure must not leave it standing after the open cleared it (#1168).
          setStatus('')
          // Kept for a retry: `reloadFrame` asks for its bytes again.
          const retry = m.retry === true && !f.take
          setCanRetry(retry)
          if (!retry) opening.current = null
          // The page kept a book on screen that answered meanwhile: it is the one read now.
          if (f.take) takeOpened(f.take)
          return
        }
        case 'highlights':
          // addHighlights' answer: one not drawn is the server's but not where its text is in this file.
          for (const h of m.highlights ?? []) if (h.status !== 'restored' && h.status !== 'listed') console.warn(`[v2] highlight ${h.id} not drawn: ${h.status}`)
          return
        case 'highlight-list': {
          // Untrusted: only what readHighlightList takes; another book's (a previous open's) is dropped.
          const l = readHighlightList(m)
          if (!l || l.key !== openedSha.current) return
          setHighlightList(l.highlights)
          // By the id the server holds (a page id re-keyed this open is still the old one on the page).
          const want = pendingHighlight.current && l.highlights.find((h) => (sync.current?.real(h.id) ?? h.id) === pendingHighlight.current)
          if (want) {
            pendingHighlight.current = null
            // The reader's own choice (they followed the link): saved where it lands (README, `goTo`). #1195: a
            // quotation has no place: the link is done with, nothing moves.
            if (!want.quotation) hostMove('goTo', [want.cfi, true])
            onHighlightShownRef.current?.()
          }
          return
        }
        case 'bookmark-list': {
          // #1314, untrusted: only what readBookmarkList takes; another book's (a previous open's) is dropped. Without
          // its list (#1354: unchanged) the one held is kept.
          const sha = openedSha.current
          setBookmarks((prev) => readBookmarkList(m, { open: sha, prev }) ?? prev)
          return
        }
        case 'highlighted': {
          platform.haptic('light')
          if (isId(m.id)) markDots.current?.made(m.id)
          // Note on a selection: its highlight is made, its editor opens (the `highlight-list` with it comes next).
          const rect = noteAsked.current
          if (!rect || !isId(m.id)) return
          noteAsked.current = null
          writingNote.current = m.id
          if (offersRef.current) onPopupEvent({ type: 'highlight', highlight: { id: m.id, rect, x: 0, y: 0 } })
          return
        }
        case 'mark-places':
          // Untrusted: only what readMarkPlaces takes.
          markDots.current?.take(m)
          return
        case 'highlight-tap': {
          // A tap on a drawn highlight: its editor where the toolbar would be, on an edge too (#2125).
          // Where no highlight is offered yet (the server's not in), nothing: never a page turn.
          const h = readHighlightTap(m)
          writingNote.current = null
          if (h && offersRef.current) onPopupEvent({ type: 'highlight', highlight: h })
          return
        }
        case 'highlight-removed': {
          // The page removed it (its editor's Delete): a tombstone on the server, for the synced book only.
          const r = readHighlightRemoved(m)
          if (!r || r.key !== openedSha.current) return
          if (dev) devNotes.current.delete(r.id)
          else if (sync.current?.target.sha256.toLowerCase() === r.key) sync.current.remove(r.id)
          return
        }
        case 'search-results': {
          // #1315, untrusted: only what readSearchResults takes; another book's or an older search's is dropped.
          const r = readSearchResults(m)
          if (!r || r.key !== openedSha.current) return
          searchRef.current = searchTake(searchRef.current, r)
          renderSearch(searchRef.current.done)
          return
        }
        case 'described': {
          const d = readDescribed(m)
          if (d) described.current.get(d.id)?.(d.meta ? d : null)
          return
        }
        case 'restored':
          // Only for the book taken last: a stale answer must not show another book as restored.
          if (!tracker.restored(m)) return
          setRestored(t('v2Reader.restore', { state: String(m.position) }))
          setMarksBook(openedSha.current)
          if (pendingChapter.current) {
            pendingChapter.current.restored = true
            chapterJump()
          }
          return
        case 'store': {
          // Keyed on the route: the production route never keeps reader data in this browser (the server only).
          const json = storeFor(readStore(m))
          if (json !== undefined) sync.current?.store(json)
          return
        }
        case 'relocate': {
          // Untrusted (the page renders the book): the chrome reads only what readRelocate takes.
          const r = readRelocate(m)
          if (!r) return
          pageDir.current = r.dir ?? pageDir.current
          // The reader moved the place: a word popup's word left it (the toolbar follows the page's selection messages).
          if (r.moved) onPopupEvent({ type: 'moved' })
          const msSinceHostMove = hostMoves.onRelocate(Date.now())
          // A scroll back up (#1855): the reader's own move toward the book's start, not a jump to a chosen place.
          // Touch only: with a mouse, a move of the pointer shows the bars.
          const back = !mouse && r.cause === 'turn' && r.fraction !== null && lastFraction.current !== null && r.fraction < lastFraction.current
          if (r.fraction !== null) lastFraction.current = r.fraction
          const bars = barsOnRelocate({ moved: r.moved, msSinceHostMove, scrolled: effectiveFlow() === 'scrolled', back })
          if (readingRef.current && bars === 'hide') hideBars()
          if (readingRef.current && bars === 'show') showBars()
          // Not after a failed open, until the next open (openTracker.mjs showsPosition: the rule and its cost).
          if (!tracker.showsPosition()) return
          sessions.relocate(r, Date.now())
          setTocIndex(r.tocIndex)
          setSectionIndex(r.index)
          setTimePlace({ fraction: r.fraction, sectionEnd: r.sectionEnd, words: r.words })
          // A jump of the reader's (Contents, search, a highlight) reads nothing on the way; the restore's landing counts.
          if (r.fraction !== null && (r.cause !== 'nav' || !jumped.current)) setReached((x) => Math.max(x ?? 0, r.fraction!))
          setStatus(r.page !== null ? `${r.page} / ${r.pages}` : percentText(r.fraction))
          setPagesNow(r.page !== null && r.pages !== null ? { page: r.page, pages: r.pages } : null)
          here.current = fixedLayout.current ? r.index : r.cfi
          if (pendingJump.current) pendingJump.current.relocated = true
          // The reader reads on from where the jump landed: the notice has done its job (and a jump never answered, too).
          if (r.cause === 'turn') {
            setGoBack(null)
            pendingJump.current = null
          }
          setAtEnd(r.atEnd)
          lastMoved.current = r.moved && r.cause === 'turn'
          // Untrusted, as the rest: only what readChapterEnd takes.
          setChapterEnd(readChapterEnd(m))
          return
        }
        case 'chapter-end':
          // #1316: the chapter end of the place last reported, known only now. Not after a failed open, as its relocate.
          if (tracker.showsPosition()) setChapterEnd(readChapterEnd(m))
          return
        case 'at-end':
          // The end of the main text, known only now (page.mjs `mainTextEnd`) for the place last reported.
          if (tracker.showsPosition() && m.atEnd === true) setAtEnd(true)
          return
        case 'chapter-text': {
          // #1316: the page's answer to this host's own request (an id it made); anything else is dropped.
          discuss.answer(readChapterText(m))
          return
        }
        case 'tap': {
          // A press that dismissed a selection sends no `tap`, a link none either. Untrusted: only what readTap
          // takes. Page-viewport px = this frame's.
          const p = readTap(m)
          if (!p) return
          sessions.activity(Date.now())
          onPopupEvent({ type: 'tap', x: p.x, text: p.text })
          return
        }
        case 'word': {
          // A saved word opens its card (popupStep). Untrusted: only what readWord takes.
          const w = readWord(m)
          if (!w) return
          sessions.activity(Date.now())
          // Dev stub: the label proves the word → showTranslation round trip (no CFI: none).
          if (dev && w.cfi) call('showTranslation', [w.cfi, w.index, `dev: ${w.word}`])
          onPopupEvent({ type: 'word', word: w })
          return
        }
        case 'key': {
          // A key pressed in the page (its frames keep focus): only what readKey takes.
          const k = readKey(m)
          if (k) sessions.activity(Date.now())
          onNavKey(k)
          return
        }
        case 'selection': {
          // Untrusted (the page renders the book): only what readSelection takes; a malformed one is dropped.
          const s = readSelection(m)
          if (!s) return
          sessions.activity(Date.now())
          onPopupEvent({ type: 'selection', selection: s })
          return
        }
        case 'selection-changing':
          onPopupEvent({ type: 'selection-changing' })
          return
        case 'selection-cleared':
          onPopupEvent({ type: 'selection-cleared' })
          return
        case 'zoom': {
          // #1921: the zoom the page applied (its call, Ctrl/Cmd ±, a pinch): shown in the settings, kept for the book.
          const z = readZoom(m)
          if (!z || !openedSha.current) return
          setZoom(z)
          writeItem(zoomStoreKey(openedSha.current), String(z.zoom))
          return
        }
        case 'goto-landed': {
          // #1933: the jump asked for last landed (or not): the way back to the place it left.
          const l = readLanded(m)
          const jump = pendingJump.current
          if (!l || !jump || !jump.ids.includes(l.id)) return
          const last = l.id === jump.ids[jump.ids.length - 1]
          // The chain is over with its last jump's answer; any jump of it that landed moved the reader.
          if (last) pendingJump.current = null
          if (!l.ok || jump.landed) return
          jump.landed = true
          if (jump.from !== null && jump.from !== jump.target) {
            const back = jumps.current.back
            if (back[back.length - 1] !== jump.from) jumps.current = { back: [...back, jump.from].slice(-50), forward: [] }
            setGoBack({ chapter: jump.chapter })
          }
          // No relocate came (a spread already shown): the place is the target. Else the relocate's place stands.
          if (last && !jump.relocated && typeof jump.target !== 'object') here.current = jump.target
          setJumpsShown((n) => n + 1)
          return
        }
        case 'find':
          // #1936: Ctrl/Cmd+F with the focus in the book (the page forwards it).
          openSearchRef.current()
          return
        case 'lightbox': {
          // #1265: an image tapped in the page (never a `tap` or `word`): what was open closes, the bars hide while it shows.
          const shown = readLightbox(m)
          if (shown === null) return
          setLightbox(shown)
          if (shown) {
            setPopup(null)
            hideBars()
          }
          return
        }
        case 'pointer-move':
          // The mouse moved over the book (the page's, throttled; no payload): the bars' mouse path.
          onMouseMove()
          return
        case 'openLink':
          if (/^https?:\/\//i.test(m.href)) window.open(m.href, '_blank', 'noopener,noreferrer')
          return
        case 'telemetry':
          // Logged only; the event is defined by the page (README, telemetry).
          console.log('[v2] telemetry', JSON.stringify(m))
          return
        case 'log':
          console.log(`[v2 page] ${m.level}: ${m.msg}`)
      }
    }
    addEventListener('message', onMessage)
    // Online-first: what did not land is written again when the tab is hidden, and by a keepalive write as it goes.
    // A hidden tab ends the reading session too (the legacy reader's rule); the next activity starts another.
    const onVisibility = () => {
      if (document.visibilityState !== 'hidden') return
      flushDraft(true)
      void sync.current?.flush()
      endSession(sessions.end(Date.now()))
    }
    // The page's last turn (#1286): its own pagehide `store` would reach a document that is unloading; taken here first.
    const onPageHide = () => {
      const last = storeFor(pageLastStore(frame.current))
      // The open editor's changed note goes with the keepalive writes (the session's notes are sent by them).
      flushDraft(true)
      sync.current?.flushKeepalive(last)
      // Queued synchronously (localStorage); a send cut by the unload goes at the next reader's flush.
      endSession(sessions.end(Date.now()))
    }
    document.addEventListener('visibilitychange', onVisibility)
    addEventListener('pagehide', onPageHide)
    // Android: the app goes to the background with no `visibilitychange` and no `pagehide`. The page's last turn is
    // taken as on `pagehide`, and the device keeps it before the push and before Android can stop the app.
    const offAppHidden = platform.onAppHidden?.(onPageHide)
    return () => {
      offAppHidden?.()
      removeEventListener('message', onMessage)
      document.removeEventListener('visibilitychange', onVisibility)
      removeEventListener('pagehide', onPageHide)
      // Leaving the route (SPA navigation): the session's last pass still writes what is unsaved.
      flushDraft()
      void holdReload(sync.current?.close())
      sync.current = null
      endSession(sessions.end(Date.now()))
    }
  }, [])

  // The reading session's heartbeat (5 min idle ends it), and what earlier visits left queued (#1313).
  useEffect(() => {
    if (!dev) void reader.flushSessions()
    const id = setInterval(() => endSession(sessions.tick(Date.now())), SESSION_HEARTBEAT_MS)
    return () => clearInterval(id)
  }, [])

  // Leaving the route (#1286): the page's last turn, taken while the frame is still in the document (a layout
  // cleanup runs before React removes it; the passive one below it, after). The session's close joins it.
  useLayoutEffect(() => () => {
    const last = storeFor(pageLastStore(frame.current))
    // Before the close: the session's last pass writes the editor's changed note too.
    flushDraft()
    void sync.current?.close(last)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // #1921: Ctrl/Cmd + and − with the focus on the host zoom a fixed-layout book, not the browser (the page does
      // the same with the focus in the book).
      // #1936: Ctrl/Cmd+F with the focus on the host: the book's search (the page's whole book, not the screen's text).
      // Not under another dialog (feedback, settings): the browser's find there.
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f' && !(e.target instanceof Element && e.target.closest('[role="dialog"]')) && openSearchRef.current()) {
        e.preventDefault()
        return
      }
      const z = fixedLayout.current && zoomKey(e)
      if (z) {
        e.preventDefault()
        call('zoom', [z])
        return
      }
      if (onNavKey(hostNavKey(e), e.target instanceof Element && !!e.target.closest('.reader-card'))) e.preventDefault()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  /** The bottom bar's height: the Finish book block sits just above it. */
  const [footerHeight, setFooterHeight] = useState(0)
  useEffect(() => {
    const f = footer.current
    if (!f || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setFooterHeight(f.offsetHeight))
    ro.observe(f)
    return () => ro.disconnect()
  }, [])

  // Hidden bars keep no focus: an invisible control must not be activated by a key.
  useEffect(() => {
    const at = document.activeElement
    if (barsHidden && at && (header.current?.contains(at) || footer.current?.contains(at))) main.current?.focus({ preventScroll: true })
  }, [barsHidden])

  /**
   * #1316: the chapter's text, read by the page, is shared with the reader's account, then the chat can open with
   * the share's id. Guarded by the identity it started under (this open, this account's store epoch): once either
   * changed, nothing is sent and nothing is shown. One share at a time per chapter.
   */
  const discussChapter = (chapter: ChapterEnd, title: string | null) => {
    const book = discussBook
    const open = opening.current
    const epoch = reader.accountEpoch()
    const asker = account.current
    const key = chapterKey(chapter)
    if (!book || !open) return
    const [highlights, fraction] = [highlightList, timePlace?.fraction]
    // One run per chapter, taken at once: two clicks in one tick make one share.
    const release = discussLocks.take(key)
    if (!release) return
    const current = () => opening.current === open && reader.accountEpoch() === epoch && account.current === asker
    const set = (state: DiscussState | undefined) => {
      if (!current()) return
      setDiscussStates((all) => {
        const { [key]: _, ...rest } = all
        return state ? { ...rest, [key]: state } : rest
      })
    }
    set({ phase: 'sharing' })
    void runDiscuss({
      canConnect: !isGuest,
      grants: listOAuthGrants,
      serverBook: async () => ({ bookId: book.bookId, fileId: book.fileId }),
      share: (server) => discuss.discuss(
        {
          ...chapter, ...server, chapterKey: key, chapterTitle: title, bookTitle: book.title, author: book.author, language: book.language,
          // #1749 wave 1: what the reader marked in this chapter, and how far they are (as at the tap).
          notes: (text) => chapterNotes(text, chapter.section, highlights, noteFor, fraction),
        },
        current,
      ),
      current,
    }).then((state) => {
      if (state?.phase === 'failed') console.warn('[v2] chapter not shared:', state.reason)
      // #1938: the grants this share read (an assistant connected from its dialog): the bar's logo follows.
      if (state?.phase === 'ready' && current()) setBarGrants(state.grants)
      // A slow answer never puts the connect dialog over a page the reader turned to meanwhile.
      set(state?.phase === 'connect' && !barDiscussOpen.current && endShown.current !== key ? undefined : state)
    }).finally(release)
  }
  /** The chapter whose share found no assistant connected: the connect dialog is open. Its close makes the chapter idle again. */
  const connectFor = Object.keys(discussStates).find((key) => discussStates[key].phase === 'connect')
  const dismissDiscuss = (key: string) => setDiscussStates(({ [key]: _, ...rest }) => rest)
  // #1316 review: another account (or none): a share in flight under the previous one shows nothing and holds
  // nothing, so the block is usable at once without reopening the book.
  useEffect(() => {
    setDiscussStates({})
    discuss.reset()
    discussLocks.reset()
  }, [accountId])
  /** Discuss is offered for the chapter the page says ended (its title the page's too), by the hosts' one rule. */
  const discussEnd = discussBook && offersDiscuss(chapterEnd) ? chapterEnd : null
  const finishShown = !!finish && finish.completedAt !== undefined && showsFinishBook({ atEnd, format: finish.format })

  /** Finish book: through the open book's session; an answer for a book no longer the open one changes nothing. */
  const finishBook = async () => {
    const s = sync.current
    if (!s) throw new Error('no book to finish')
    const completedAt = await s.complete()
    if (sync.current === s) setFinish({ format: s.target.format, completedAt })
  }

  // #1901: the end of the main text, reached by the reader's own move, finishes the book by itself, once per open.
  // The move's own place is saved a moment later (the page's `store`, then the server's write): with no place there
  // yet, it tries again, a few times. A failure says nothing: the block's button stays for a retry.
  useEffect(() => {
    if (!finishShown || !lastMoved.current || autoFinished.current) return
    // Armed once per open, a finished book too: a reset elsewhere later is never undone by itself.
    autoFinished.current = true
    if (finish?.completedAt !== null) return
    const s = sync.current
    const attempt = (left: number): void => {
      // Only for the book it was armed for: another open meanwhile takes `sync.current`.
      if (sync.current !== s) return
      finishBook().catch((e: unknown) => {
        if (left > 0 && e instanceof Error && e.message === NO_PLACE_YET) setTimeout(() => attempt(left - 1), AUTO_FINISH_RETRY_MS)
        else console.warn('[v2] automatic finish failed:', e)
      })
    }
    // Not cancelled when the block hides: the reader turned on, past the end the book was armed at.
    attempt(3)
  }, [finishShown, finish?.completedAt])

  // Applied live: the page re-lays the book out where it is (README, `settings`).
  useEffect(() => {
    if (ready.current) call('settings', [settings])
  }, [settings])
  // #1271: the setting switched: the page draws or hides the glosses on screen at once.
  useEffect(() => {
    if (marks.current.show === glosses) return
    marks.current = { ...marks.current, show: glosses }
    sendMarks()
  }, [glosses])
  /**
   * A contents entry the reader chose (the dialog). Chosen: the page saves where it lands
   * (README, `goTo`). It is the current one at once: a jump within the view on screen may send no relocate.
   */
  const goToc = (e: TocEntry) => {
    setTocIndex(e.index)
    hostMove('goTo', [e.href, true])
  }
  /**
   * #1930: a jump of the reader's: the place it leaves goes on Back's list (Forward's empties), and the "Go back"
   * notice names the chapter it left. The page saves where the jump lands, as any chosen goTo.
   */
  const jumpTo = (target: string | number | { fraction: number }) => {
    // #1933: the way back is offered once the page says the jump landed (`goto-landed`). Two quick jumps before the
    // first one lands: the place they both left. An earlier jump's notice goes now.
    const earlier = pendingJump.current
    const id = crypto.randomUUID()
    pendingJump.current = earlier && !earlier.landed
      ? { ...earlier, ids: [...earlier.ids, id], target, relocated: false }
      : { ids: [id], from: here.current, chapter: chapterNow.current, target, landed: false, relocated: false }
    setGoBack(null)
    hostMove('goTo', [target, true, id])
  }
  /** #1930: a contents entry chosen in the dialog: a jump. */
  const jumpToc = (e: TocEntry) => {
    setTocIndex(e.index)
    jumpTo(e.href)
  }
  /** #1930: a page of the bottom bar (typed, or the slider's): a PDF's page by its section, else its part of the text. */
  const goToPage = (n: number) => {
    const p = pagesNow
    if (!p) return
    jumpTo(fixedLayout.current ? n - 1 : { fraction: (n - 0.5) / p.pages })
  }
  /** #1930: Back and Forward over the jumps (the bar's arrows, the notice): each keeps the place it leaves for the other. */
  const travel = (dir: 'back' | 'forward') => {
    const { back, forward } = jumps.current
    const list = dir === 'back' ? back : forward
    const target = list[list.length - 1]
    if (target === undefined) return
    const from = here.current
    const rest = list.slice(0, -1)
    const other = from === null ? (dir === 'back' ? forward : back) : [...(dir === 'back' ? forward : back), from]
    jumps.current = dir === 'back' ? { back: rest, forward: other } : { back: other, forward: rest }
    pendingJump.current = null
    setGoBack(null)
    setJumpsShown((n) => n + 1)
    // The place is the target at once: a landing that sends no relocate (a book's cover) keeps Back and Forward right.
    here.current = target
    hostMove('goTo', [target, true])
  }
  // The notice is a hint, not a dialog: it goes by itself.
  useEffect(() => {
    if (!goBack) return
    const id = setTimeout(() => setGoBack(null), GO_BACK_MS)
    return () => clearTimeout(id)
  }, [goBack])
  /** #1312: highlights are offered (the dev route always; the production route once the server's are in). */
  const offersHighlights = annotatable && (dev || highlightsReady)
  const offersRef = useRef(false)
  offersRef.current = offersHighlights
  const noteFor = (id: string) => (dev ? devNotes.current.get(id) ?? null : sync.current?.note(id) ?? null)
  const tapped = popup?.kind === 'highlight' ? highlightList.find((h) => h.id === popup.id) : undefined
  // #1312 review: tapped while the server holds it as deleted (a 409 `deleted`, another device): no editor; it leaves the page.
  const tappedDeleted = !!tapped && !dev && !!sync.current?.deleted(tapped.id)
  useEffect(() => {
    if (!tappedDeleted || !tapped) return
    call('removeHighlight', [tapped.id])
    setPopup(null)
  }, [tappedDeleted])
  const editor: HighlightEditor | null = tapped && offersHighlights && !tappedDeleted ? {
    item: tapped,
    note: noteFor(tapped.id),
    onRecolor: (color) => call('recolorHighlight', [tapped.id, color]),
    // Held here, with the session of the book it was opened in: written whatever closes the editor (Save included).
    // The baseline is the host's once set (a flush moves it); the session, the one the editor opened in.
    onDraft: (d) => {
      const was = editorDraft.current
      const now = d && { text: d.text, from: was ? was.from : d.from, id: tapped.id, session: was?.session ?? sync.current }
      editorDraft.current = now
      // #2126: each keystroke is kept on this device at once: a stopped app loses nothing.
      if (!now) return
      const typed = noteChange(now.text, now.from)
      now.session?.draft(now.id, typed === undefined ? now.from : typed, now.from)
    },
    onDelete: () => call('removeHighlight', [tapped.id]),
    writing: writingNote.current === tapped.id,
  } : null
  const highlightAs = (color: HighlightColor, noteAt: typeof noteAsked.current = null) => {
    noteAsked.current = noteAt
    call('highlightSelection', [color])
  }
  /** One tap for a highlight with a note. A passage that is a highlight already keeps its colour. */
  const noteOnSelection = () => {
    const at = popupRef.current?.kind === 'selection' ? popupRef.current : null
    highlightAs((at?.cfi && highlightList.find((h) => h.cfi === at.cfi)?.color) || 'yellow', at?.rect ?? { x: 0, y: 0, w: 0, h: 0 })
  }
  /** A highlight or a bookmark chosen in its list, or a search result (#1315): the reader's choice, saved where it lands. */
  const goHighlight = (h: { cfi: string }) => jumpTo(h.cfi)
  /**
   * #1314: bookmarks are the book's annotations, offered as highlights are (never before the server's are in: a write
   * would duplicate one). The button adds one at the place on screen, or removes the one there; the page answers a
   * removal with `highlight-removed`, the tombstone's path.
   */
  // #1350: on a page-based book too (no highlights: a PDF, a CBZ), once the server's annotations are in.
  const offersMarks = (annotatable || bookmarkable) && (dev || highlightsReady)
  const bookmarkHere = offersMarks && bookmarks ? bookmarks.here : null
  // Only for the book being read, where the book takes bookmarks (or holds some). Kept on the bars while the page says
  // none can be made now (bookmarks being placed, nothing to keep on this screen): disabled, so the bars never shift.
  const offersBookmark = reading && offersMarks && (bookmarkable || !!bookmarks?.bookmarks.length)
  const bookmarkEnabled = !!bookmarks && (bookmarks.can || !!bookmarks.here)
  /** The reader tapped the button: its icon answers once. A page turn changes the icon with no motion. */
  const [bookmarkTapped, setBookmarkTapped] = useState(false)
  const toggleBookmark = () => (setBookmarkTapped(true), bookmarkHere ? call('removeBookmark', [bookmarkHere]) : (platform.haptic('light'), call('addBookmark')))
  /** The Bookmarks tab: where the book can take one, or holds some already. */
  const bookmarksTab = offersMarks && (bookmarkable || !!bookmarks?.bookmarks.length)
    ? { items: bookmarks?.bookmarks ?? [], can: !!bookmarks?.can, placing: !bookmarks || bookmarks.placing, onGo: goHighlight, onRemove: (id: string) => call('removeBookmark', [id]) }
    : null

  /** Never a section number (#1261): the percent, then the current entry's title when there is one. */
  const sections = tocAround(toc, tocIndex)
  const currentEntry = sections.current
  chapterNow.current = currentEntry?.label.trim() ?? ''
  // Read at render: a relocate that changes it renders the host (its status) too.
  const rtl = pageDir.current === 'rtl'
  /** #1885: the chapter the reader is in, as a chapter end names one: what the bar's Discuss shares. */
  const currentChapter: ChapterEnd | null = currentEntry
    ? { tocIndex: currentEntry.index, section: sectionIndex ?? 0, title: currentEntry.label.trim().slice(0, 200) || null }
    : null
  /** #1956/#1958: the chapter the reader is in, as the Notes and Words tabs key it (a book with no contents: its section). */
  const notesKey = currentEntry ? chapterKey({ tocIndex: currentEntry.index, section: 0 }) : sectionIndex !== null ? chapterKey({ tocIndex: null, section: sectionIndex }) : null
  const offersBarDiscuss = reflowable && offersDiscuss(currentChapter)
  const statusLine = status && currentEntry ? `${status} · ${currentEntry.label}` : status

  const chooseFlow = (next: Flow) => {
    if (next === flow) return
    setFlow(next)
    flowRef.current = next
    writeItem(FLOW_KEY, next)
    if (ready.current) call('flow', [next])
  }

  const online = useOnline()
  /**
   * #1938: the assistant the bar's Discuss button shows (its logo, its name in the tooltip): the reader's connected one,
   * asked once per book online; null: none connected, not asked yet, or the request failed (a neutral icon).
   */
  const [barGrants, setBarGrants] = useState<readonly { clientName: string }[]>([])
  const discussBookId = discussBook?.bookId ?? null
  useEffect(() => {
    // Another book, account or connection: the previous one's assistant goes at once (a failed ask keeps none).
    setBarGrants([])
    if (!discussBookId || !online || isGuest) return
    let live = true
    listOAuthGrants()
      .then((grants) => { if (live) setBarGrants(grants) })
      .catch(() => {})
    return () => { live = false }
  }, [discussBookId, online, isGuest, accountId])
  // Worked out each render: a choice made in a share's menu (remembered, and `setChosen` renders) shows at once.
  const [, setChosen] = useState<Assistant | null>(null)
  const barAssistant: Assistant | null = assistantShown(barGrants, parseAssistant(readItem(REVIEW_ASSISTANT_KEY)))
  const assistantName = barAssistant === 'claude' ? 'Claude' : barAssistant === 'chatgpt' ? 'ChatGPT' : null
  const discussLabel = assistantName ? t('v2Reader.discussWith', { assistant: assistantName }) : t('v2Reader.discussAssistant')
  /** #1915: what the assistant worked out in this book, online only (the book page's lists). */
  const discussedIn = online && discussBook ? discussBook.bookId : null
  const checkpoints = useCheckpoints(discussedIn)
  const { insights, reload: reloadInsights } = useBookReviews(discussedIn ? { userBookId: discussedIn } : null)
  /** ADR-036: the highlights and notes of the friend who shares this book, when the reader turned them on. */
  const friendName = discussBook?.sharedBy ?? null
  const friendNotes = useFriendNotes(online && !isGuest && discussBook && friendName ? discussBook.bookId : null)
  const friendShown = friendNotes.on && friendNotes.materials
  const friendTapped = popup?.kind === 'highlight' && friendShown ? friendShown.highlights.find((h) => h.id === popup.id) : undefined
  // After the reader's own (`onHighlights`): theirs are framed over them. The whole list each time; off: none.
  const friendDrawn = useRef(false)
  useEffect(() => {
    if (!highlightsReady || (!friendShown && !friendDrawn.current)) return
    friendDrawn.current = !!friendShown
    call('friendHighlights', [friendShown ? friendShown.highlights.flatMap((h) => (h.cfi ? [{ id: h.id, cfi: h.cfi, quote: h.selectedText.slice(0, 64), selectedText: h.selectedText, color: h.color }] : [])) : []])
  }, [highlightsReady, friendShown])
  /** #1960: the chapter whose note form is open, and the last chapter (`book/key`) whose note was saved. */
  const [noteSheet, setNoteSheet] = useState<NoteChapter | null>(null)
  const [noteSaved, setNoteSaved] = useState<string | null>(null)
  // While the note form is open, the connect dialog would take the focus from what the reader writes.
  endShown.current = discussEnd && !noteSheet ? chapterKey(discussEnd) : null
  // Another account (or none): no form or "saved" of the previous one.
  useEffect(() => { setNoteSheet(null); setNoteSaved(null) }, [accountId])
  const contentsShown = tocOpen && reading
  /** #1958: the saved words of this book, read when the book opens and each time the Contents panel opens; a save and a removal here change the list at once. */
  const [bookWords, setBookWords] = useState<{ bookId: string; words: BookWord[] | null; failed: boolean } | null>(null)
  const wordsBookId = vocabBook?.id ?? null
  useEffect(() => {
    if (!wordsBookId || (!contentsShown && bookWords?.bookId === wordsBookId && bookWords.words)) return
    let live = true
    setBookWords((b) => (b?.bookId === wordsBookId ? { ...b, failed: false } : { bookId: wordsBookId, words: null, failed: false }))
    platform.vocabulary.getBookWords(wordsBookId).then(
      (words) => { if (live) setBookWords({ bookId: wordsBookId, words, failed: false }) },
      () => { if (live) setBookWords((b) => ({ bookId: wordsBookId, words: b?.bookId === wordsBookId ? b.words : null, failed: !(b?.bookId === wordsBookId && b.words) })) },
    )
    return () => { live = false }
  }, [contentsShown, wordsBookId])
  const markBar = useRef<HTMLSpanElement>(null)
  const markLine = useRef<HTMLDivElement>(null)
  // A dot leaves the word when the card is back in it.
  const [cardLeaves, setCardLeaves] = useState(false)
  useEffect(() => {
    if (popup) return setCardLeaves(true)
    const timer = setTimeout(() => setCardLeaves(false), still() ? 0 : GROW_MS)
    return () => clearTimeout(timer)
  }, [popup])
  const { unseen, add: addUnseen, seen } = useUnseen(marksBook)
  const sideHandle = useRef<HTMLButtonElement>(null)
  /** Counts the marks that arrived at the side menu's handle. */
  const [arrived, setArrived] = useState(0)
  const marked = useMarkDots({
    book: marksBook,
    highlights: highlightList,
    words: wordsBookId && bookWords?.bookId === wordsBookId ? bookWords.words : null,
    busy: !!popup || cardLeaves,
    kept: (id) => dev || !!sync.current?.kept(id),
    ask: (request, asks, shown) => call('placeMarks', [request, asks, shown]),
    onKept: (m) => {
      // A wide screen shows its dots on the bar: nothing waits there.
      if (!phoneRef.current) return
      addUnseen(m.color ? 'highlights' : 'words', m.id)
      setArrived((n) => n + 1)
    },
  })
  markDots.current = marked
  const goMark = (d: Dot) => jumpTo(d.cfi)
  /** Where a dot lands now: on the slider, or on the thin line with the bars hidden. On a phone: in the side menu's handle. */
  const landing = (d: Dot) => {
    if (phone) {
      const at = sideHandle.current?.getBoundingClientRect()
      return at ? { x: at.right - 11, y: at.top + at.height / 2 } : null
    }
    const box = (barsHiddenRef.current ? markLine : markBar).current?.getBoundingClientRect()
    return box && pagesNow ? { x: box.left + THUMB_PX + placeOnBar(d.fraction, pagesNow.pages) * (box.width - 2 * THUMB_PX), y: box.top + box.height / 2 } : null
  }
  useEffect(() => {
    const describe = marksDescribe.current
    if (!contentsShown || !describe) return
    marksDescribe.current = null
    const open = opening.current
    void describe().then((d) => {
      if (opening.current !== open) return
      // No answer in time (a slow phone): asked again, on its own, the next time the panel opens.
      if (!d) marksDescribe.current = () => describeOpen(open!)
      else setChapterStarts(tocForServer(d.toc))
    })
  }, [contentsShown])
  /** #1915: the Contents panel's marks of each chapter row (`chapterRows`, #1926), by its entry's index (the book page's map). */
  const tocMarks: TocMarks = useMemo(() => new Map(chapterMap({
    toc: chapterStarts, at: timePlace?.fraction ?? null, frontier: reached, finished: !!finish?.completedAt, insights, checkpoints,
    // A quotation (#1195) names no spine file: in no chapter here.
    highlights: highlightList.map((h) => ({ id: h.id, text: h.text, note: null, color: h.color ?? 'yellow', chapterKey: null, section: h.quotation ? null : spineIndexOf(h.cfi) })),
  }).chapters.flatMap((c) => {
    const index = /^toc-(\d+)$/.exec(c.key)?.[1]
    return index ? [[Number(index), { read: c.mark === 'read', discussed: c.insights.length + c.checkpoints.length > 0, highlights: c.highlights.length }] as const] : []
  })), [chapterStarts, timePlace?.fraction, reached, finish?.completedAt, insights, checkpoints, highlightList])
  // The screen stays on while a book is open.
  useEffect(() => (reading ? platform.keepAwake() : undefined), [reading])
  // The Android Back key closes what is open over the book first. An open panel takes Back itself (ReaderPanel).
  const overBook = lightboxOpen || !!popup
  useEffect(() => {
    if (!overBook) return
    return platform.onBackButton(() => {
      if (lightboxRef.current) call('closeLightbox')
      else if (popupRef.current) closePopup(popupRef.current.kind === 'selection')
    })
  }, [overBook])

  // #1885: a talk with the assistant at any moment, any format. Online only: the chat and the grants need the network
  // (Android reads offline). A reflowable book shares the chapter the reader is in, as at a chapter's end (the same rule:
  // not a cover or contents page). Anything else (a fixed layout: PDF, CBZ; front matter) opens a chat about the book, no
  // text shared. On a phone its button is in the side menu.
  const discussLook = phone ? { className: 'reader-side__btn', icon: barAssistant ? <AssistantLogo assistant={barAssistant} size={26} /> : <SideIcon name="discuss" /> } : undefined
  const discussButton = !reading || !discussBook ? null : !offersBarDiscuss ? (
    <AssistantMenu
      iconLabel={discussLabel}
      icon={<AssistantLogo assistant={barAssistant} />}
      {...discussLook}
      onOpenChange={(o) => { if (o) showBars() }}
      book={{ title: discussBook.title, author: discussBook.author, bookId: discussBook.bookId }}
      current={currentEntry ? { slug: chapterKey({ tocIndex: currentEntry.index, section: 0 }), title: currentEntry.label, reviewed: false } : null}
    />
  ) : currentChapter && (
    <BarDiscuss
      label={discussLabel}
      assistant={barAssistant}
      {...discussLook}
      title={currentChapter.title ?? discussBook.title}
      state={discussStates[chapterKey(currentChapter)]}
      onShare={() => discussChapter(currentChapter, currentChapter.title)}
      onPick={setChosen}
      onOpenChange={(o) => { barDiscussOpen.current = o; if (o) showBars() }}
    />
  )
  const onReport = capabilitiesFor(user ?? null).isAccount ? () => setFeedbackOpen(true) : undefined
  const settingsRows: SettingsRows = {
    settings, onUpdate: updateSettings, typography: reflowable,
    zoom: !reflowable && zoom ? { ...zoom, onChange: (z) => call('zoom', [z]) } : undefined,
    translation: { on: translates, onChange: setTranslates },
    glosses: annotatable ? { on: glosses, onChange: setGlosses } : undefined,
    friend: friendName && friendNotes.materials && ((annotatable && friendNotes.materials.highlights.some((h) => h.cfi)) || friendNotes.materials.notes.length > 0) ? { name: friendName, on: friendNotes.on, onChange: friendNotes.choose } : undefined,
    flow: { value: flow, onChange: chooseFlow },
  }
  const lists: Omit<TocProps, 'onClose'> = {
    toc, tocIndex, marks: tocMarks, onGo: jumpToc,
    highlights: offersHighlights ? { items: highlightList, noteOf: noteFor, onGo: goHighlight } : null,
    bookmarks: bookmarksTab,
    // #1956: a synced book's notes, read-only; the chapter the reader is in is the one the bar names (a book with no
    // contents: the section on screen, its `section-N` key).
    words: wordsBookId ? { toc: chapterStarts, currentKey: notesKey, words: bookWords?.bookId === wordsBookId ? bookWords.words : null, failed: bookWords?.bookId === wordsBookId && bookWords.failed } : null,
    notes: discussBook ? { toc: chapterStarts, currentKey: notesKey, insights, checkpoints, online, friend: friendShown && friendName ? { name: friendName, notes: friendShown.notes } : null } : null,
    search: reading && search.searchable ? { search, onQuery: askSearch, onGo: goHighlight } : null,
    searchKey: searchBook,
  }

  return (
    <main ref={main} tabIndex={-1} className={`reader-page v2-reader${barsHidden ? ' immersive-mode' : ''}`} data-bars={barsHidden ? 'hidden' : 'shown'} onMouseMove={onMouseMove}>
      {/* #1267: past the bars to the book (the legacy reader's skip link); the frame takes focus, its keys turn pages. */}
      <a href={`#${BOOK_ID}`} className="skip-link" inert={lightboxOpen} onClick={(e) => { e.preventDefault(); frame.current?.focus() }}>{t('v2Reader.skipToBook')}</a>
      {/* Legacy reader's bars (reader.css); hidden ones stay reachable by Tab, and focus shows them. */}
      <header ref={header} className="reader-top-bar" onFocus={showBars} inert={lightboxOpen}>
        <div className="reader-top-bar__left">
          {backUrl && (
            <BackLink to={backUrl} label={t('v2Reader.back')} />
          )}
          <div className="reader-top-bar__title">
            <span className="reader-top-bar__book-title" data-testid="v2-heading">{heading ?? idleHeading}</span>
            {phone && reading && currentEntry && <span className="reader-top-bar__chapter">{currentEntry.label}</span>}
            {discussBook && <Companions bookId={discussBook.bookId} />}
          </div>
        </div>
        <div className="reader-top-bar__right">
          {toolbar}
          {/* #1936: icons only, a tooltip each. The Contents panel: the contents, highlights, bookmarks and the search. */}
          {!phone && reading && (toc.length > 0 || offersHighlights || !!bookmarksTab || search.searchable) && (
            <button className="reader-top-bar__btn" onClick={() => setTocOpen(true)} aria-label={t('v2Reader.contents')} title={t('v2Reader.contents')}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
              </svg>
            </button>
          )}
          {!phone && online && discussButton}
          {offersBookmark && (
            // One name, its state in aria-pressed (#1314 review): a toggle's label never changes with its state.
            <button className="reader-top-bar__btn" data-testid="v2-bookmark" aria-pressed={!!bookmarkHere} aria-label={t('reader.chrome.bookmark')} title={t('reader.chrome.bookmark')} disabled={!bookmarkEnabled} onClick={toggleBookmark}>
              {/* Filled while a bookmark is on screen. */}
              <svg className={bookmarkTapped ? 'reader-bookmark--tapped' : undefined} onAnimationEnd={() => setBookmarkTapped(false)}
                width="20" height="20" viewBox="0 0 24 24" fill="currentColor" fillOpacity={bookmarkHere ? 1 : 0} stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M19 21l-7-5-7 5V5a2 2 0 012-2h10a2 2 0 012 2z" />
              </svg>
            </button>
          )}
          {/* #1859, #2103: a problem found while reading is reported from the book; the sheet opens over it. */}
          {!phone && <ReaderMore onOpen={showBars} onSettings={() => setSettingsOpen(true)} onReport={onReport} />}
        </div>
      </header>
      {/* The states: in layout above the frame (never over the book), never hidden with the bars. */}
      {/* Never inert as a whole (#1267 review): its status and alert regions are still announced with an image open;
          only its buttons are, so Tab out of the lightbox never lands on them. The route's `children` (a load error)
          show only before a book is on screen, when no lightbox can be. */}
      <div className="v2-reader__notices">
        {saveStatus !== 'saved' && (
          <span role="status" data-testid="v2-not-saved">{t(SAVE_MESSAGE[saveStatus])}</span>
        )}
        {offer && (
          <div role="status" aria-label={t('v2Reader.newerPlaceLabel')} data-testid="v2-newer-place">
            {t('v2Reader.newerPlace', { percent: Math.round((offer.fraction ?? 0) * 100) })}{' '}
            <button inert={lightboxOpen} onClick={() => setOffer(null)}>{t('v2Reader.stayHere')}</button>{' '}
            {/* Chosen: the page saves where it lands (README, `goTo`). */}
            <button inert={lightboxOpen} onClick={() => { hostMove('goTo', [offer, true]); setOffer(null) }}>{t('v2Reader.goThere')}</button>
          </div>
        )}
        <NoteConflicts items={noteConflicts} inert={lightboxOpen} onResolve={(d, mine) => { sync.current?.resolveNote(d, mine); setNotesSeen((n) => n + 1) }} />
        {readFailed && (
          <span role="alert" data-testid="v2-read-failed">
            {t('v2Reader.readFailed')} <button inert={lightboxOpen} onClick={() => retryRead.current?.()}>{t('v2Reader.retry')}</button>
          </span>
        )}
        {dev && <span data-testid="v2-restore">{restored}</span>}
        {overdue && (
          <span role="alert" data-testid="v2-overdue">
            {overdue === 'ready'
              ? (dev ? t('v2Reader.frameFailedDev', { path: FRAME_SRC, seconds: readyDeadlineMs / 1000 }) : t('v2Reader.frameFailed', { seconds: readyDeadlineMs / 1000 }))
              : t('v2Reader.openTimeout', { name: opening.current?.originalName ?? '', seconds: Math.ceil(openedDeadlineMs(openedBytes.current) / 1000) })}{' '}
            <button inert={lightboxOpen} onClick={reloadFrame}>{t('v2Reader.retry')}</button>
          </span>
        )}
        {stopped && (
          <span role="alert" data-testid="v2-stopped">
            {t('v2Reader.bookStopped', { name: opening.current?.originalName ?? '' })}{' '}
            <button inert={lightboxOpen} onClick={reloadFrame}>{t('v2Reader.retry')}</button>
          </span>
        )}
        {error && (
          <span role="alert">
            {error}{canRetry && <>{' '}<button inert={lightboxOpen} onClick={() => { setError(null); setCanRetry(false); reloadFrame() }}>{t('v2Reader.retry')}</button></>}
          </span>
        )}
        {children}
      </div>
      {/* allow-same-origin is required: foliate reads its section frames' documents, and under an opaque
          origin every nested frame gets its own. So the page shares the app's origin, and the page CSP is the
          only script barrier (README "Sandbox"). A book script past it would reach this origin's localStorage
          AND its /api session cookie. The shell itself is public (it carries no data, nginx serves it to
          anyone); what is gated is the route that hands it a book: the reader's own `/me/v2` session.
          A second origin: docs/internal/v2/v2-reader-web-hosting.md. */}
      {/* Sibling keys are namespaced: frameLoad and searchBook both start at 0 (#1586). */}
      <iframe key={`frame-${frameLoad}`} ref={frame} id={BOOK_ID} title={t('v2Reader.frameTitle')} sandbox="allow-scripts allow-same-origin" src={FRAME_SRC} className="v2-reader__frame" />
      {/* #1385: touch, bars hidden (moved off screen): a tap where a bar was shows the bars instead of reaching the
          book, where it would turn the page. Desktop needs none: a mouse move shows them. */}
      {barsHidden && !mouse && reading && !lightboxOpen && (
        <>
          <div className="v2-reader__reveal v2-reader__reveal--top" data-testid="v2-reveal-top" aria-hidden="true" onClick={showBars} />
          <div className="v2-reader__reveal v2-reader__reveal--bottom" data-testid="v2-reveal-bottom" aria-hidden="true" onClick={showBars} />
        </>
      )}
      <footer ref={footer} className="reader-footer" onFocus={showBars} inert={lightboxOpen}>
        {phone && reading && pagesNow ? <PageBar phone hidden={barsHidden} pages={pagesNow} onGo={goToPage} />
          : phone && <div className="reader-footer__progress" aria-hidden="true"><div style={{ width: `${Math.round((timePlace?.fraction ?? 0) * 100)}%` }} /></div>}
        {/* A wide screen (#1930): « Back Forward | the page (a field on a click), the chapter, the slider | the time
            left ». The chapters before and after by their titles in their names (#1919). A right-to-left book: the
            chapter before is on the right, as its side arrows go. The phone's bar stays small: ‹ place › (Contents
            goes to a chapter). */}
        {reading && !phone && (
          <div className={`v2-reader__bar-end v2-reader__bar-end--${rtl ? 'right' : 'left'}`}>
            <button className="reader-top-bar__btn v2-reader__icon" data-testid="v2-prev-section" disabled={!sections.prev}
              aria-label={sections.prev ? t('v2Reader.prevSection', { title: sections.prev.label }) : t('v2Reader.prevChapter')}
              title={sections.prev?.label} onClick={() => sections.prev && goToc(sections.prev)}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={rtl ? 'M6 17l5-5-5-5M13 17l5-5-5-5' : 'M18 17l-5-5 5-5M11 17l-5-5 5-5'} /></svg>
            </button>
            <button className="reader-top-bar__btn v2-reader__icon" data-testid="v2-back" disabled={!jumps.current.back.length}
              aria-label={t('v2Reader.jumpBack')} title={t('v2Reader.jumpBack')} onClick={() => travel('back')}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={rtl ? { transform: 'scaleX(-1)' } : undefined}><path d="M9 14L4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 010 11H11" /></svg>
            </button>
            <button className="reader-top-bar__btn v2-reader__icon" data-testid="v2-forward" disabled={!jumps.current.forward.length}
              aria-label={t('v2Reader.jumpForward')} title={t('v2Reader.jumpForward')} onClick={() => travel('forward')}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={rtl ? undefined : { transform: 'scaleX(-1)' }}><path d="M9 14L4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 010 11H11" /></svg>
            </button>
          </div>
        )}
        <div className="reader-footer__info v2-reader__footer">
          {phone && <button className="reader-top-bar__btn reader-footer__chevron" aria-label={t('reader.chrome.prevPage')} onClick={() => hostMove('prev')}>‹</button>}
          {phone ? (
            // The same text as on a wide screen; reader.css draws the chapter over the place.
            <span className="reader-footer__counter reader-footer__place" data-testid="v2-status">
              <span>{status}</span>
              {status && currentEntry && <><span className="reader-footer__sep"> · </span><span className="reader-footer__chapter">{currentEntry.label}</span></>}
            </span>
          ) : (
            <span className="reader-footer__counter v2-reader__place" data-testid="v2-status">
              {pagesNow && reading ? (
                <>
                  <PageBar hidden={barsHidden} pages={pagesNow} onGo={goToPage} dots={marked.dots} landed={marked.landed} onMark={goMark} track={markBar} />
                  {currentEntry && <span className="v2-reader__place-chapter">{currentEntry.label}</span>}
                </>
              ) : statusLine}
            </span>
          )}
          {status && timePlace && <TimeLeft {...timePlace} book={phone ? 'none' : mouse ? 'tooltip' : 'line'} />}
          {phone && <button className="reader-top-bar__btn reader-footer__chevron" aria-label={t('reader.chrome.nextPage')} onClick={() => hostMove('next')}>›</button>}
        </div>
        {reading && !phone && (
          <div className={`v2-reader__bar-end v2-reader__bar-end--${rtl ? 'left' : 'right'}`}>
            <button className="reader-top-bar__btn v2-reader__icon" data-testid="v2-next-section" disabled={!sections.next}
              aria-label={sections.next ? t('v2Reader.nextSection', { title: sections.next.label }) : t('v2Reader.nextChapter')}
              title={sections.next?.label} onClick={() => sections.next && goToc(sections.next)}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={rtl ? 'M18 17l-5-5 5-5M11 17l-5-5 5-5' : 'M6 17l5-5-5-5M13 17l5-5-5-5'} /></svg>
            </button>
          </div>
        )}
      </footer>
      {/* A new mark with the bars hidden: a thin line takes its dot, then goes. On a phone the side menu's handle takes it. */}
      {!phone && reading && barsHidden && !lightboxOpen && pagesNow && marked.line.round > 0 && (
        <div key={marked.line.round} ref={markLine} className={`mark-line${marked.line.round > 1 ? ' mark-line--again' : ''}`} aria-hidden="true" data-testid="mark-line" style={{ '--read': placeOnBar(timePlace?.fraction ?? 0, pagesNow.pages) } as CSSProperties}>
          {marked.dots.filter((d) => marked.line.ids.has(d.id)).map((d) => (
            <span key={d.id} className={`mark-dot${d.id === marked.landed ? ' mark-dot--landed' : ''}${d.color ? '' : ' mark-dot--word'}`} style={{ '--at': placeOnBar(d.fraction, pagesNow.pages), background: d.color ? HIGHLIGHT_FILL[d.color] : undefined } as CSSProperties} />
          ))}
        </div>
      )}
      {reading && marked.jumps.map((j) => <MarkJump key={j.dot.id} jump={j} to={() => landing(j.dot)} onLand={() => marked.land(j.dot.id)} />)}
      {/* #1930: after a jump, the way back to the chapter it left: the notice goes with a turn, its close button, or
          after a while. */}
      {reading && goBack && !lightboxOpen && (
        <div className="v2-reader__go-back" role="status">
          <button type="button" className="v2-reader__go-back-btn" onClick={() => travel('back')}>
            {goBack.chapter ? t('v2Reader.goBackTo', { chapter: goBack.chapter }) : t('v2Reader.jumpBack')}
          </button>
          <button type="button" className="v2-reader__go-back-close" aria-label={t('v2Reader.goBackClose')} onClick={() => setGoBack(null)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
          </button>
        </div>
      )}
      {/* A wide screen: the page turns from two big arrows at the screen's edges, not from the bottom bar (owner
          2026-12-15). Over the frame's margins; faint until the mouse is on one. */}
      {/* A right-to-left book goes forward to the left, as its keys and taps do. */}
      {!phone && reading && !lightboxOpen && (
        <>
          <button className="v2-reader__side v2-reader__side--prev" aria-label={t(rtl ? 'reader.chrome.nextPage' : 'reader.chrome.prevPage')} onClick={() => sideTurn(rtl ? 'next' : 'prev')}>
            <svg width="28" height="56" viewBox="0 0 28 56" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 4L6 28l16 24" /></svg>
          </button>
          <button className="v2-reader__side v2-reader__side--next" aria-label={t(rtl ? 'reader.chrome.prevPage' : 'reader.chrome.nextPage')} onClick={() => sideTurn(rtl ? 'prev' : 'next')}>
            <svg width="28" height="56" viewBox="0 0 28 56" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 4l16 24L6 52" /></svg>
          </button>
        </>
      )}
      {/* Over the frame, above the bottom bar (or the screen's edge with the bars hidden), out of flow: showing it
          must never resize the frame, or foliate re-lays out, `atEnd` turns false, the block hides, and it loops. */}
      {(finishShown || discussEnd) && (
        // Hidden and inert under the lightbox (#1267 review), kept mounted: a write in flight or its failure stays.
        <div className="v2-reader__finish reader-assistant" data-testid="v2-finish-block" inert={lightboxOpen} style={{ '--v2-finish-above': `${barsHidden ? 0 : footerHeight}px`, visibility: lightboxOpen ? 'hidden' : undefined } as CSSProperties}>
          {discussEnd && (
            <ChapterDiscuss key={chapterKey(discussEnd)} title={discussEnd.title} state={discussStates[chapterKey(discussEnd)]} onShare={() => discussChapter(discussEnd, discussEnd.title)} onPick={setChosen} />
          )}
          {/* #1960: the reader's own note on this chapter, online only (the note lives on the server). */}
          {/* One form at a time: a second would drop the first's draft. */}
          {discussEnd && discussBook && online && !noteSheet && (
            <ChapterNote key={`note-${chapterKey(discussEnd)}`} title={discussEnd.title} saved={noteSaved === `${discussBook.bookId}/${chapterKey(discussEnd)}`}
              onOpen={() => setNoteSheet({ bookId: discussBook.bookId, chapterKey: chapterKey(discussEnd), title: discussEnd.title })} />
          )}
          {finishShown && finish && <FinishBook finished={!!finish.completedAt} onFinish={finishBook} library={backUrl} />}
        </div>
      )}
      {/* Before the dialogs: a sheet of the side menu gives the focus back first, then the dialog that follows it takes it. */}
      {phone ? (
        <ReaderSide
          live={tocOpen}
          onLive={setTocOpen}
          reading={reading}
          rest={barsHidden}
          hidden={overBook || cardLeaves}
          pulse={arrived}
          handle={sideHandle}
          title={heading ?? idleHeading}
          // No book on the screen yet: the settings and the report only.
          lists={reading ? lists : { toc: [], tocIndex: null, onGo: jumpToc }}
          settings={settingsRows}
          discuss={discussButton && !online ? 'offline' : discussButton}
          discussLabel={discussLabel}
          onFeedback={onReport}
          unseen={unseen}
          onSeen={seen}
          searchAsked={searchAsked}
        />
      ) : (
        <>
          <ReaderSettingsDrawer open={settingsOpen} {...settingsRows} onClose={() => setSettingsOpen(false)} />
          <TocDrawer open={contentsShown} {...lists} onClose={() => setTocOpen(false)} searchAsked={searchAsked} />
        </>
      )}
      {connectFor && <ConnectAssistantDialog className={READER_SHEET} onClose={() => dismissDiscuss(connectFor)} />}
      {/* #1960: out of the end-of-chapter block, so the draft outlives it; only for the open book. */}
      {noteSheet && noteSheet.bookId === discussBook?.bookId && (
        <ChapterNoteSheet key={`${noteSheet.bookId}/${noteSheet.chapterKey}`} chapter={noteSheet} onClose={() => setNoteSheet(null)}
          onSaved={() => {
            const saved = noteSheet
            setNoteSaved(`${saved.bookId}/${saved.chapterKey}`)
            setNoteSheet((now) => (now === saved ? null : now))
            reloadInsights()
          }} />
      )}
      {reading && (
        // Keyed: a new book language starts the card's state again.
        <ReaderPopups
          key={bookLanguage}
          popup={popup}
          above={barsHidden ? 0 : footerHeight}
          // .reader-top-bar's height, the system bar aside.
          below={barsHidden ? 0 : 56}
          // A wide screen with a mouse: next to the word. A phone or a touch screen: at the bottom, or at the top.
          frame={frame}
          wordGone={wordGone}
          anchored={mouse && !phone}
          bookLanguage={bookLanguage}
          marksLanguage={marksLanguage}
          bookId={vocabBook?.id}
          bookTitle={vocabBook?.title}
          chapterOf={chapterOf}
          onHighlight={offersHighlights ? (color) => highlightAs(color) : undefined}
          onNote={offersHighlights ? noteOnSelection : undefined}
          highlight={editor}
          friend={friendTapped && friendName ? { id: friendTapped.id, name: friendName, text: friendTapped.selectedText.slice(0, 200), note: friendTapped.noteText } : null}
          onMarks={(words) => {
            // None over none changes nothing on the page.
            if (!words.length && !marks.current.words.length) return
            marks.current = { ...marks.current, words }
            sendMarks()
          }}
          onWordSaved={(inBook, word) => {
            setBookWords((b) => (b?.bookId === inBook && b.words && !b.words.some((w) => w.id === word.id) ? { ...b, words: [...b.words, word] } : b))
            if (inBook === wordsBookId) marked.made(word.id)
          }}
          onWordRemoved={(id) => setBookWords((b) => b && { ...b, words: b.words && b.words.filter((w) => w.id !== id) })}
          onClose={closePopup}
          lang={ttsLanguage}
          // Read aloud at the voice's own speed: this is a reader, not an audiobook (owner 2026-12-17).
          ttsSpeed={1}
          onSpoken={(r) => call('speaking', r ? [r.cfi, r.index] : [null])}
        />
      )}
      {feedbackOpen && <FeedbackDialog from="reading screen" onClose={() => setFeedbackOpen(false)} />}
    </main>
  )
}

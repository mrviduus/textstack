import { useState } from 'react'
import { plural } from '@textstack/shared'
import { useTranslation } from '../hooks/useTranslation'
import { tocAround, type TocEntry } from '../../../../packages/reader/src/toc.mjs'
import type { HighlightItem } from '../../../../packages/reader/src/highlights.mjs'
import type { BookmarkItem } from '../../../../packages/reader/src/bookmarks.mjs'
import { COLOR_MAP } from './decorationColors'
import { ReaderPanel } from './ReaderPanel'
import { SearchPane, type SearchTab } from './ReaderSearch'
import { ReaderNotes, type NotesTab } from './ReaderNotes'
import { ReaderWords, type WordsTab } from './ReaderWords'
import { Drop } from '../components/Drop'
import { SideIcon } from './SideIcons'

/** `toc` through `readToc`, `tocIndex` through `readRelocate` (toc.mjs: the book is untrusted); `onGo`: the entry the reader chose. */
interface Props {
  toc: TocEntry[]
  tocIndex: number | null
  onGo: (entry: TocEntry) => void
  /** #1915: the marks of each chapter row (`chapterRows`, #1926), by its entry's index; an entry with none shows none. */
  marks?: TocMarks
}

/** #1915: a chapter read, discussed (an insight or a checkpoint), its number of highlights; by the entry's index. */
export type TocMarks = ReadonlyMap<number, { read: boolean; discussed: boolean; highlights: number }>

/** #1312: the Highlights tab (absent where the host offers no highlights: an image or PDF book, the server's not in yet). */
interface HighlightsTab {
  /** The page's `highlight-list` (in book order, drawn ones only). */
  items: HighlightItem[]
  /** The host's note of one (the page holds none). */
  noteOf: (id: string) => string | null
  onGo: (item: HighlightItem) => void
}

/** #1314: the Bookmarks tab, offered with the Highlights tab. */
interface BookmarksTab {
  /** The page's `bookmark-list` items (in book order). */
  items: BookmarkItem[]
  /** One can be made at the place on screen (the page's `can`): the empty list says how, or that this page takes none. */
  can: boolean
  /** Bookmarks are still being placed (or the page has not said yet): the empty list says they are loading. */
  placing: boolean
  onGo: (item: BookmarkItem) => void
  /** The row's remove button: the page removes it and the host tombstones it, wherever in the book it is. */
  onRemove: (id: string) => void
}

export type TocTab = 'contents' | 'highlights' | 'bookmarks' | 'notes' | 'words' | 'search'

/** What the Contents panel and the phone's side menu show. A list that is not offered is absent. */
export interface TocProps extends Props {
  onClose: () => void
  highlights?: HighlightsTab | null
  bookmarks?: BookmarksTab | null
  /** #1956: the Notes tab, read-only (a synced book of the reader's own). */
  notes?: NotesTab | null
  /** #1958: the Words tab, read-only (a book whose words are saved). */
  words?: WordsTab | null
  /** #1936: the Search tab, where the book can be searched (not a CBZ or a PDF); `searchKey` is the open's (a new book's tab starts empty). */
  search?: SearchTab | null; searchKey?: number
}

/**
 * The V2 reader's table of contents (#1261): a `ReaderPanel` (a side drawer; a phone has `ReaderSide`), the entries
 * indented by depth, the current one marked and focused on open (which scrolls it into view). Closing gives focus back.
 * With `highlights` (#1312) a Highlights tab beside Contents, the legacy drawer's (a book with no contents opens on
 * it): each highlight's text and note as text, in book order; a tap jumps there. With `bookmarks` (#1314) a Bookmarks
 * tab too: each bookmark's first words as text, in book order; a tap jumps there.
 */
export function TocDrawer({ open, toc, tocIndex, marks, onGo, onClose, highlights, bookmarks, notes, words, search, searchKey, searchAsked }: TocProps & {
  open: boolean
  /** #1936: Ctrl/Cmd+F asked for the Search tab: a new number each time (the panel may be open already). */
  searchAsked?: number
}) {
  const { t } = useTranslation()
  const [chosenTab, setTab] = useState<TocTab>('contents')
  // Set in the render that asks (not an effect): the panel's focus, taken as it opens, is the Search field's.
  const [askedSeen, setAskedSeen] = useState(searchAsked ?? 0)
  if ((searchAsked ?? 0) !== askedSeen) {
    setAskedSeen(searchAsked ?? 0)
    if (search) setTab('search')
  }
  // The tab chosen while it is offered; else Contents when the book has any, else the first list offered.
  const offered = { contents: toc.length > 0, highlights: !!highlights, bookmarks: !!bookmarks, notes: !!notes, words: !!words, search: !!search }
  const tab = offered[chosenTab] ? chosenTab
    : offered.contents || (!highlights && !bookmarks && !notes && !words && !search) ? 'contents' : highlights ? 'highlights' : bookmarks ? 'bookmarks' : notes ? 'notes' : words ? 'words' : 'search'
  // Search's field takes the focus (or, opened again on results, its first result: no keyboard over the list).
  const focus = tab === 'notes' || tab === 'words' ? '.reader-notes__scope-btn.active' : tab !== 'search' ? '[aria-current]' : search?.search.results.length ? '.reader-search-drawer__result' : '.reader-search-drawer__input'
  return (
    // Focus goes to the current entry (which scrolls it into view).
    <ReaderPanel open={open} onClose={onClose} label={t('v2Reader.contents')} className="reader-toc-drawer" focus={focus}>
      {() => (<>
        {/* #1936: Ctrl/Cmd+F with the focus in the panel: its Search tab (the panel keeps its keys from the window). */}
        <div className="reader-toc-drawer__keys" onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f' && search) {
            e.preventDefault()
            setTab('search')
          }
        }}>
        <div className="reader-toc-drawer__header">
          {highlights || bookmarks || notes || words || search ? (
            <div className="reader-toc-drawer__tabs" role="tablist"><Drop />
              {toc.length > 0 && (
                <button role="tab" aria-selected={tab === 'contents'} className={`reader-toc-drawer__tab${tab === 'contents' ? ' active' : ''}`} onClick={() => setTab('contents')}>
                  {t('v2Reader.contents')}
                </button>
              )}
              {highlights && (
                <button role="tab" aria-selected={tab === 'highlights'} className={`reader-toc-drawer__tab${tab === 'highlights' ? ' active' : ''}`} onClick={() => setTab('highlights')} data-testid="v2-highlights-tab">
                  {t('reader.toc.highlightsTab')} {highlights.items.length > 0 && `(${highlights.items.length})`}
                </button>
              )}
              {bookmarks && (
                <button role="tab" aria-selected={tab === 'bookmarks'} className={`reader-toc-drawer__tab${tab === 'bookmarks' ? ' active' : ''}`} onClick={() => setTab('bookmarks')} data-testid="v2-bookmarks-tab">
                  {t('reader.chrome.bookmarks')} {bookmarks.items.length > 0 && `(${bookmarks.items.length})`}
                </button>
              )}
              {notes && (
                <button role="tab" aria-selected={tab === 'notes'} className={`reader-toc-drawer__tab${tab === 'notes' ? ' active' : ''}`} onClick={() => setTab('notes')}>
                  {t('reader.notes.tab')}
                </button>
              )}
              {words && (
                <button role="tab" aria-selected={tab === 'words'} className={`reader-toc-drawer__tab${tab === 'words' ? ' active' : ''}`} onClick={() => setTab('words')}>
                  {t('reader.words.tab')}
                </button>
              )}
              {search && (
                <button role="tab" aria-selected={tab === 'search'} className={`reader-toc-drawer__tab${tab === 'search' ? ' active' : ''}`} onClick={() => setTab('search')} data-testid="v2-search-tab">
                  {t('v2Reader.search')}
                </button>
              )}
            </div>
          ) : (
            <h3>{t('v2Reader.contents')}</h3>
          )}
          <button onClick={onClose} className="reader-toc-drawer__close" aria-label={t('v2Reader.closeContents')}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        <TocPane tab={tab} toc={toc} tocIndex={tocIndex} marks={marks} onGo={onGo} onClose={onClose} highlights={highlights} bookmarks={bookmarks} notes={notes} words={words} search={search} searchKey={searchKey} />
        </div>
      </>)}
    </ReaderPanel>
  )
}

/** One list of the panel. `icons`: a chapter's marks as icons, not words. `fresh`: what the reader made and sees here for the first time. */
export function TocPane({ tab, toc, tocIndex, marks, onGo, onClose, highlights, bookmarks, notes, words, search, searchKey, icons = false, fresh }: TocProps & {
  tab: TocTab; icons?: boolean; fresh?: ReadonlySet<string>
}) {
  const { t } = useTranslation()
  const { current } = tocAround(toc, tocIndex)
  return (
    <>
      {tab === 'notes' && notes && <ReaderNotes {...notes} />}
      {tab === 'words' && words && <ReaderWords {...words} fresh={fresh} />}
      {tab === 'search' && search && <SearchPane key={`search-${searchKey ?? 0}`} {...search} onClose={onClose} />}
      {tab === 'highlights' && highlights && (
        <ul className="reader-toc-drawer__list" data-testid="v2-highlights-list">
          {highlights.items.map((h) => {
            const note = highlights.noteOf(h.id)
            return (
              <li key={h.id} className="reader-toc-drawer__bookmark-item" data-new={fresh?.has(h.id) || undefined}>
                {/* #1195: a quotation (the earlier reader's highlight) is listed, never drawn: nowhere to go. */}
                <button type="button" className="reader-toc-drawer__item reader-toc-drawer__hl-item" disabled={h.quotation} onClick={() => { highlights.onGo(h); onClose() }}>
                  <span className="reader-toc-drawer__hl-swatch" style={{ backgroundColor: COLOR_MAP[h.color] }} aria-hidden="true" />
                  {/* The book's text and the reader's note: React text only (untrusted). */}
                  <span className="reader-toc-drawer__hl-body">
                    <span className="reader-toc-drawer__hl-text">{h.text}</span>
                    {note && <span className="reader-toc-drawer__hl-note">{note}</span>}
                  </span>
                </button>
              </li>
            )
          })}
          {highlights.items.length === 0 && <li className="reader-toc-drawer__empty">{t('reader.toc.highlightsEmpty')}</li>}
        </ul>
      )}
      {tab === 'bookmarks' && bookmarks && (
        <ul className="reader-toc-drawer__list" data-testid="v2-bookmarks-list">
          {bookmarks.items.map((b) => (
            <li key={b.id} className="reader-toc-drawer__bookmark-item">
              <button type="button" className="reader-toc-drawer__item reader-toc-drawer__hl-item" data-testid="v2-bookmark-row" onClick={() => { bookmarks.onGo(b); onClose() }}>
                {/* The book's text: React text only (untrusted). */}
                <span className="reader-toc-drawer__hl-body">
                  <span className="reader-toc-drawer__hl-text">{b.text}</span>
                </span>
              </button>
              {/* Named by the bookmark's words: a screen reader tells the rows' buttons apart. */}
              <button type="button" className="reader-toc-drawer__remove" data-testid="v2-bookmark-remove" aria-label={`${t('reader.chrome.removeBookmark')}: ${b.text}`} title={t('reader.chrome.removeBookmark')} onClick={() => bookmarks.onRemove(b.id)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M18 6L6 18M6 6l12 12" />
                </svg>
              </button>
            </li>
          ))}
          {bookmarks.items.length === 0 && (
            <li className="reader-toc-drawer__empty">{t(bookmarks.placing ? 'reader.chrome.bookmarksLoading' : bookmarks.can ? 'reader.chrome.bookmarksEmpty' : 'reader.chrome.bookmarksNotHere')}</li>
          )}
        </ul>
      )}
      {tab === 'contents' && <ul className="reader-toc-drawer__list">
        {toc.map((e) => {
          const m = marks?.get(e.index)
          // #1915: the title and its marks in words, apart (inline spans run together in a name).
          const said = m && [e.label, m.highlights > 0 && plural(m.highlights, t('library.bookChapters.highlight'), t('library.bookChapters.highlights')),
            m.discussed && t('library.bookChapters.discussed'), m.read && t('library.bookChapters.read')].filter(Boolean).join(', ')
          return (
          <li key={e.index}>
            <button
              type="button"
              className={`reader-toc-drawer__item reader-toc-drawer__hl-item${e === current ? ' active' : ''}`}
              aria-current={e === current ? 'true' : undefined}
              aria-label={said || undefined}
              data-depth={e.depth}
              style={{ paddingLeft: 16 + e.depth * 16 }}
              onClick={() => {
                onGo(e)
                onClose()
              }}
            >
              <span className="reader-toc-drawer__title">{e.label}</span>
              {/* #1915: the book page's marks (said by the button's name). */}
              {m && m.highlights > 0 && <span className="reader-toc-drawer__count">{icons ? <><SideIcon name="highlights" size={18} />{m.highlights}</> : plural(m.highlights, t('library.bookChapters.highlight'), t('library.bookChapters.highlights'))}</span>}
              {m?.discussed && (icons ? <span className="reader-toc-drawer__count"><SideIcon name="discuss" size={18} /></span> : <span className="reader-toc-drawer__discussed">{t('library.bookChapters.discussed')}</span>)}
              {m?.read && (
                <svg className="reader-toc-drawer__read" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                  <path d="M20 6L9 17l-5-5" />
                </svg>
              )}
            </button>
          </li>
          )
        })}
      </ul>}
    </>
  )
}

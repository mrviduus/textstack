import { useState, useEffect, useCallback, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { OPENED_AT_KEY, catalogApi, parseOpenedAt, resumeBook, type WishlistItem } from '@textstack/shared'
import { readItem } from '../lib/safeLocalStorage'
import { useHighlightedBook } from '../hooks/useHighlightedBook'
import { useLanguage } from '../context/LanguageContext'
import { useTranslation } from '../hooks/useTranslation'
import { SeoHead } from '../components/SeoHead'
import { UploadDropZone } from '../components/library/UploadDropZone'
import { LibrarySidebar } from '../components/library/LibrarySidebar'
import { useLibrarySource } from '../hooks/useLibrarySource'
import { LibraryStatusTabs } from '../components/library/LibraryStatusTabs'
import { LibrarySearch, LibrarySearchResults } from '../search/library'
import { useLibrarySort } from '../hooks/useLibrarySort'
import { useOnline } from '../hooks/useOnline'
import { useLibraryStatus } from '../hooks/useLibraryStatus'
import { useLibrarySearch } from '../hooks/useLibrarySearch'
import { NO_PROGRESS, NO_SAVED, useLibraryFind } from '../search/useLibraryFind'
import { useSuggest } from '../search/useSuggest'
import {
  matchesQuery, onShelf, buildLibraryEntries, countEntries, filterEntries, sortEntries, type LibraryEntry,
} from '@textstack/shared'
import { UserBookCard } from '../components/library/UserBookCard'
import { BulkActionBar } from '../components/library/BulkActionBar'
import { useLibrarySelection } from '../hooks/useLibrarySelection'
import { EmptyState } from '../components/EmptyState'
import { openUpload } from '../lib/openUpload'
import type { UserBook } from '../api/userBooks'
import { appReady } from '../loading/scene'
import { platform } from '../platform'
import { Toast } from '../components/Toast'
import { SyncStatus } from '../components/SyncStatus'
import { AppUpdateBar } from '../components/AppUpdateBar'
import { LibraryToolbar } from '../components/library/LibraryToolbar'
import { UploadBookListItem } from '../components/library/UploadBookListItem'
import { emitDataChanges, useDataChange } from '../lib/dataEvents'
import { WantToReadList } from '../components/library/WantToReadList'
import { useUserTags } from '../hooks/useUserTags'
import { TagPill } from '../components/library/TagPill'

type ViewMode = 'list' | 'grid'

export function LibraryPage() {
  const { isAuthenticated, isLoading: authLoading, openAuthModal } = useAuth()
  // Android lists the books on the device with no session.
  const canList = isAuthenticated || platform.library.withoutSession
  const { language } = useLanguage()
  const { t } = useTranslation()
  const librarySource = useLibrarySource()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const highlightedBookId = useHighlightedBook()
  const [userBooks, setUserBooks] = useState<UserBook[]>([])
  const [userBooksLoading, setUserBooksLoading] = useState(false)
  /** The first answer came, or failed. */
  const [listed, setListed] = useState(false)
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    return (localStorage.getItem('library-view') as ViewMode) || 'list'
  })
  const online = useOnline()
  const { sort, setSort } = useLibrarySort('saved')
  const { status: chosenStatus, setStatus } = useLibraryStatus()
  // "Want to read" is on the server: with no session the address cannot open it.
  const status = chosenStatus === 'wantToRead' && !isAuthenticated ? 'all' : chosenStatus
  const { query, debouncedQuery: queryD, setQuery } = useLibrarySearch()
  const selection = useLibrarySelection()
  const [bulkBusy, setBulkBusy] = useState(false)

  const { tags: shelves } = useUserTags()
  // #2002: the shelf lives in the address (?tag=) only. It never writes into the search field.
  const chooseShelf = librarySource.setTag

  // Persist view mode
  useEffect(() => {
    localStorage.setItem('library-view', viewMode)
  }, [viewMode])

  // Fetch user books
  // Only the last call shows its answer: one that started before a delete still has the book.
  const lastFetch = useRef(0)
  const fetchUserBooks = useCallback(async () => {
    if (!canList) return
    const call = ++lastFetch.current
    setUserBooksLoading(true)
    try {
      const books = await platform.library.getUserBooks(setUserBooks)
      if (call === lastFetch.current) setUserBooks(books)
    } catch {
      // Ignore errors
    } finally {
      if (call === lastFetch.current) {
        setUserBooksLoading(false)
        setListed(true)
      }
    }
  }, [canList, isAuthenticated])

  useEffect(() => {
    fetchUserBooks()
  }, [fetchUserBooks])

  // The start scene of the Android app ends on the library with its books.
  useEffect(() => {
    if (listed && !authLoading) appReady()
  }, [listed, authLoading])

  // Back from a book page comes back to the same place. The list loads after the mount, so the browser's own
  // restore lands on a short page (Android: always at the top). The place is saved on each tap: when a lazy page
  // loads, the library is hidden first and the scroll is 0 by the time it unmounts. Each history entry has its own.
  const { key: entryKey } = useLocation()
  const navigationType = useNavigationType()
  const backTo = useRef(navigationType === 'POP' ? Number(sessionStorage.getItem(`library-scroll:${entryKey}`)) : 0)
  useEffect(() => {
    const save = () => sessionStorage.setItem(`library-scroll:${entryKey}`, String(window.scrollY))
    document.addEventListener('click', save, true)
    return () => document.removeEventListener('click', save, true)
  }, [entryKey])
  useEffect(() => {
    if (backTo.current > 0 && userBooks.length > 0) {
      window.scrollTo(0, backTo.current)
      backTo.current = 0
    }
  }, [userBooks.length])

  // Cross-component refresh: any add/delete/update in user-books anywhere in
  // the app (upload modal, action menu, bulk bar, detail page, etc) refetches
  // here. See lib/dataEvents.ts for the bus.
  // Android: a sync pass may have pulled changes from the other devices (#1861).
  useDataChange(['user-books', 'sync'], fetchUserBooks)

  // "Want to read" (#1752): on the server, so only with a session (a guest has one).
  const [wishlist, setWishlist] = useState<WishlistItem[]>([])
  const fetchWishlist = useCallback(() => {
    if (!isAuthenticated) { setWishlist([]); return }
    catalogApi.listWishlist().then(setWishlist, () => {})
  }, [isAuthenticated])
  useEffect(() => { fetchWishlist() }, [fetchWishlist])
  useDataChange('wishlist', fetchWishlist)
  const removeWanted = (item: WishlistItem) => {
    setWishlist((items) => items.filter((i) => i.id !== item.id))
    catalogApi.removeFromWishlist(item.id).catch(fetchWishlist)
  }

  // Shared semantics (packages/shared library/entries) — same as mobile.
  const sourceEntries = buildLibraryEntries(NO_SAVED, userBooks, 'uploads')
  const combinedCounts = countEntries(sourceEntries, NO_PROGRESS)
  const combinedItems = (status === 'wantToRead' ? [] : filterEntries(sourceEntries, status, NO_PROGRESS)).filter((c) =>
    c.kind === 'upload' && onShelf(c.book, librarySource.tag) && matchesQuery(c.book, queryD))
  const renderList: LibraryEntry<never, UserBook>[] = sortEntries(combinedItems, sort, NO_PROGRESS, parseOpenedAt(readItem(OPENED_AT_KEY)))
  const sortedUserBooks: UserBook[] = renderList.flatMap(c => (c.kind === 'upload' ? [c.book] : []))
  // #1952: the book the reader reads now, first, on the whole library only (no filter, shelf or search). With no
  // network, one that opens now (#2084).
  const resume = status === 'all' && !queryD && !librarySource.tag && !selection.active ? resumeBook(userBooks.filter((b) => online || b.onDevice !== false), parseOpenedAt(readItem(OPENED_AT_KEY))) : null

  // Bulk handlers (uploads tab) — defined here so sortedUserBooks is in scope
  const runBulk = async (op: () => Promise<void>) => {
    setBulkBusy(true)
    try { await op() } finally { setBulkBusy(false) }
  }
  const ids = () => Array.from(selection.selected)
  const onBulkFinish = () => runBulk(async () => {
    await platform.library.bulkFinishUserBooks(ids(), true)
    selection.exit()
    emitDataChanges(['user-books', 'shelves'])
  })
  const onBulkDelete = () => {
    const titles = userBooks.filter(b => selection.selected.has(b.id)).slice(0, 5).map(b => b.title)
    const more = selection.count - titles.length
    const msg = `Delete ${selection.count} book${selection.count === 1 ? '' : 's'}?\n\n` +
      titles.join('\n') + (more > 0 ? `\n…and ${more} more` : '')
    if (!window.confirm(msg)) return
    runBulk(async () => {
      await platform.library.bulkDeleteUserBooks(ids())
      selection.exit()
      emitDataChanges(['user-books', 'shelves'])
    })
  }
  // The one search field (#1770): with text, the library shows the matches of all tabs, then Open Library.
  const find = useLibraryFind({ query, debouncedQuery: queryD, userBooks, wishlist, sort, onSearching: selection.exit })
  // #1876: the books of other readers and of Open Library, while the reader types.
  const suggest = useSuggest(find.searching ? find.catalogWords : '')

  const onSelectAllVisible = () => selection.selectAll(sortedUserBooks.map(b => ({ id: b.id })))

  useEffect(() => {
    if (!selection.active) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault()
        onSelectAllVisible()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection.active, sortedUserBooks])

  if (authLoading) {
    return (
      <>
      <div className="library-page">
        <SeoHead title={t('library.title')} noindex />
        <div className="library-page__loading">{t('library.loading')}</div>
      </div>
      </>
    )
  }

  if (!canList) {
    return (
      <>
      <div className="library-page">
        <SeoHead title={t('library.title')} noindex />
        {/* No UploadDropZone here: the guest session replaces this screen, and the picked file would go with it. The
            dialog of the header stays. */}
        <EmptyState className="empty-state--first-book" title={t('library.firstVisit.title')} subtitle={t('library.firstVisit.text')}>
          <button type="button" className="empty-state__btn empty-state__btn--primary press-main" onClick={openUpload}>{t('library.firstBook.upload')}</button>
          <p className="empty-state__subtitle">
            {t('library.firstVisit.account')} <button type="button" className="empty-state__link" onClick={() => openAuthModal()}>{t('library.signedOut.signIn')}</button>
          </p>
        </EmptyState>
      </div>
      </>
    )
  }

  return (
    <>
    <div className="library-page library-page--stitch">
      <SeoHead title={t('library.title')} noindex />

      {/* Sidebar */}
      {sidebarOpen && (
        <div
          className="library-sidebar-v3__backdrop"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}
      <aside className={`library-sidebar-v3 ${sidebarOpen ? 'library-sidebar-v3--open' : ''}`}>
        <LibrarySidebar
          source={librarySource.source}
          tag={librarySource.tag}
          counts={{ all: userBooks.length }}
          onSourceChange={(s) => {
            librarySource.setSource(s)
            setSidebarOpen(false)
          }}
          onTagChange={(next) => {
            setSidebarOpen(false)
            chooseShelf(next)
          }}
        />
      </aside>

      {/* Main Content */}
      <main className={`library-main${userBooks.length === 0 ? ' library-main--empty' : ''}`}>
        <header className="library-header">
          <button
            type="button"
            className="library-sidebar-toggle"
            onClick={() => setSidebarOpen(true)}
            aria-label={t('library.sidebar.open')}
          >
            <span className="material-icons-outlined">menu</span>
            {t('library.sidebar.open')}
          </button>
          <h1 className="library-header__title">{t('library.title')}</h1>
          {/* A guest's address is the server's placeholder, not the reader's. */}
        </header>

        {(() => {
          const totalRaw = userBooks.length
          const totalVisible = renderList.length
          const isLoadingAny = userBooksLoading && userBooks.length === 0

          return (
            <div id="library-grid" style={{ scrollMarginTop: '90px' }}>
              <LibrarySearch value={query} onChange={setQuery} onSubmit={find.searchCatalog} />

              <AppUpdateBar />

              {!isAuthenticated && totalRaw > 0 && (
                <div className="library-signed-out" role="status">
                  <span>{t('library.signedOut.banner')}</span>
                  <button type="button" className="library-signed-out__action" onClick={() => openAuthModal()}>
                    {t('library.signedOut.signIn')}
                  </button>
                </div>
              )}

              {find.searching ? (
                <LibrarySearchResults
                  words={find.catalogWords}
                  books={find.foundBooks}
                  wanted={find.foundWanted}
                  readers={suggest.readers}
                  catalog={suggest.catalog}
                  language={language}
                  onSearchCatalog={find.searchCatalog}
                  onBookChange={fetchUserBooks}
                />
              ) : (<>
              {resume && (
                <section className="library-resume" aria-labelledby="library-resume-title">
                  <h2 id="library-resume-title" className="library-resume__title">{t('library.continueReading')}</h2>
                  <UploadBookListItem book={resume} language={language} highlighted={false} onChange={fetchUserBooks} t={t} />
                </section>
              )}
              {/* #1952: the shelves, on a narrow screen (a wide one has them in the side column). */}
              {shelves.length > 0 && (
                <nav className="library-shelves" aria-label={t('library.sidebar.tags')}>
                  {shelves.map((s) => (
                    <TagPill key={s.tag} tag={s.tag} size="md" active={librarySource.tag === s.tag} onClick={() => chooseShelf(librarySource.tag === s.tag ? null : s.tag)} />
                  ))}
                </nav>
              )}
              {/* Toolbar (single, unified) */}
              <LibraryToolbar
                sort={sort}
                onSortChange={setSort}
                // Bulk finish and delete are the server's: not offered with no session.
                showSelectButton={isAuthenticated && userBooks.length > 0}
                selectionActive={selection.active}
                onToggleSelection={() => selection.active ? selection.exit() : selection.enter()}
                viewMode={viewMode}
                onViewModeChange={setViewMode}
                t={t}
              />
              {isAuthenticated && <SyncStatus />}

              {(totalRaw > 0 || wishlist.length > 0 || status === 'wantToRead') && (
                <LibraryStatusTabs
                  value={status}
                  onChange={setStatus}
                  counts={{ ...combinedCounts, wantToRead: wishlist.length }}
                  showWantToRead={isAuthenticated}
                />
              )}

              {isLoadingAny && <div className="library-page__loading">{t('library.loading')}</div>}
              {status === 'wantToRead' ? (
                <WantToReadList items={wishlist} onRemove={removeWanted} t={t} />
              ) : totalRaw === 0 ? (
                <UploadDropZone hidden={isLoadingAny} />
              ) : totalVisible === 0 ? (
                <div className="library-filters__empty">
                  <p>{t('library.filter.empty')}</p>
                  {/* #2002: a shelf first (it can be gone, with no pill to tap), then the status. One address write per tap. */}
                  <button type="button" onClick={() => (librarySource.tag ? librarySource.setTag(null) : setStatus('all'))}>{t('library.filter.clear')}</button>
                </div>
              ) : viewMode === 'list' ? (
                <div className="library-list">
                  {sortedUserBooks.map((book) => (
                    <UploadBookListItem
                      key={`upload-${book.id}`}
                      book={book}
                      language={language}
                      highlighted={highlightedBookId === book.id}
                      onChange={fetchUserBooks}
                      t={t}
                    />
                  ))}
                </div>
              ) : (
                <div className="library-page__grid">
                  {sortedUserBooks.map((book) => (
                      <UserBookCard
                        key={`upload-${book.id}`}
                        book={book}
                        onDelete={fetchUserBooks}
                        onUpdate={fetchUserBooks}
                        progress={{ percent: book.progressPercent, chapterSlug: book.progressChapterSlug, updatedAt: book.progressUpdatedAt }}
                        highlighted={highlightedBookId === book.id}
                        selectable={selection.active}
                        selected={selection.isSelected(book.id)}
                        onSelectToggle={selection.toggle}
                      />
                  ))}
                </div>
              )}
              </>)}
            </div>
          )
        })()}

      </main>

      {/* FAB */}

      {find.catalogFailed && <Toast message={t('catalog.unavailable')} onClose={find.clearCatalogFailed} />}

      {selection.active && !find.searching && (
        <BulkActionBar
          count={selection.count}
          onCancel={selection.exit}
          onSelectAll={onSelectAllVisible}
          onMarkFinished={onBulkFinish}
          onDelete={onBulkDelete}
          busy={bulkBusy}
        />
      )}
    </div>
    </>
  )
}

import { useEffect, useState } from 'react'
import { ApiError, grantsApi, type BookInsight, type MapChapter, type SharedMaterials } from '@textstack/shared'
import { COLOR_MAP } from '../../reader/decorationColors'
import { useTranslation } from '../../hooks/useTranslation'
import { ReaderSafety } from '../friends/ReaderSafety'
import { BookNotes } from './BookNotes'

/**
 * The materials that the owner of a friend's book opened to this reader (ADR-036 section 5); null when there are none
 * to read. They stay in memory only. `again`: a change of it asks the server again, and a 404 (the owner closed them)
 * takes them off the page. Another error keeps what the page shows.
 */
export function useSharedMaterials(bookId: string | null, again: unknown): SharedMaterials | null {
  const [held, setHeld] = useState<{ bookId: string; materials: SharedMaterials } | null>(null)
  useEffect(() => {
    if (!bookId) return
    let cancelled = false
    grantsApi.getSharedMaterials(bookId).then(
      (materials) => { if (!cancelled) setHeld({ bookId, materials }) },
      (e) => { if (!cancelled && e instanceof ApiError && e.status === 404) setHeld(null) },
    )
    return () => { cancelled = true }
  }, [bookId, again])
  return held && held.bookId === bookId ? held.materials : null
}

/** The owner's notes in the shape that `BookNotes` shows. */
export function friendInsights(notes: SharedMaterials['notes'], toc: MapChapter[]): BookInsight[] {
  const titleOf = new Map(toc.map((c) => [c.key, c.title]))
  return notes.map((n) => ({
    id: n.id, editionId: null, userBookId: null, chapterSlug: n.chapterKey, chapterNumber: null,
    chapterTitle: (n.chapterKey && titleOf.get(n.chapterKey)) || null, text: n.text, question: null, source: n.source,
    createdAt: n.createdAt, updatedAt: n.createdAt,
  }))
}

/** The tab "From {name}" of a friend's book: the owner's highlights, notes and flashcards. Read only. */
export function FriendMaterials({ userId, name, materials, toc, readerBase }: { userId: string; name: string; materials: SharedMaterials; toc: MapChapter[]; readerBase: string }) {
  const { t } = useTranslation()
  const { highlights, notes, flashcards } = materials
  const titleOf = new Map(toc.map((c) => [c.key, c.title]))
  const insights = friendInsights(notes, toc)
  if (highlights.length + notes.length + flashcards.length === 0) {
    return <p className="book-tabs__empty">{t('library.friendMaterials.empty', { name })}</p>
  }
  return (
    <>
      <div className="friend-materials__head">
        <p className="book-review__about">{t('library.friendMaterials.about', { name })}</p>
        <ReaderSafety userId={userId} name={name} />
      </div>
      {highlights.length > 0 && (
        <section className="book-notes__group" aria-labelledby="friend-highlights">
          <h2 id="friend-highlights" className="book-notes__title">{t('library.bookTabs.highlights')}</h2>
          <ol className="book-insights__list book-map__items">
            {highlights.map((h) => (
              <li key={h.id} className="book-map__highlight friend-materials__highlight">
                <span className="book-map__swatch" style={{ backgroundColor: COLOR_MAP[h.color as keyof typeof COLOR_MAP] ?? COLOR_MAP.yellow }} aria-hidden="true" />
                <span className="book-map__highlight-body">
                  <span className="book-map__highlight-text">{h.selectedText}</span>
                  {h.noteText && <span className="book-map__highlight-note">{h.noteText}</span>}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
      {insights.length > 0 && <BookNotes toc={toc} insights={insights} checkpoints={[]} readerBase={readerBase} sourceOf={(i) => (i.source === 'reader' ? name : undefined)} />}
      {flashcards.length > 0 && (
        <section className="book-notes__group" aria-labelledby="friend-cards">
          <h2 id="friend-cards" className="book-notes__title">{t('library.cards.title')}</h2>
          <ol className="book-insights__list">
            {flashcards.map((c) => (
              <li key={c.id} className="book-insights__item">
                <details className="book-checkpoint">
                  <summary className="book-checkpoint__summary">
                    {c.chapterKey && titleOf.has(c.chapterKey) && <span className="book-insights__scope">{titleOf.get(c.chapterKey)}</span>}
                    <span className="book-insights__question book-cards__text">{c.question}</span>
                  </summary>
                  <p className="book-cards__text">{c.answer}</p>
                </details>
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  )
}

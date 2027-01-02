import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { questionCardsApi, syncApi, type QuestionCard } from '@textstack/shared'
import { useOnline } from '../../hooks/useOnline'
import { useTranslation } from '../../hooks/useTranslation'

type Chapter = { key: string; title: string }

/**
 * #2118 (ADR-040): the flashcards of the book, in the Review tab: the reader (or their assistant) writes a question and
 * an answer; the reader edits, deletes and reviews them. Online only: with no network the words' part of the tab says so.
 */
export function BookCards({ bookId, chapters, reviewPath }: { bookId: string; chapters: Chapter[]; reviewPath: string }) {
  const { t } = useTranslation()
  const online = useOnline()
  const [cards, setCards] = useState<QuestionCard[] | null>(null)
  const [failed, setFailed] = useState(false)
  /** The open form: a card to edit, 'new', or null for none. */
  const [writing, setWriting] = useState<QuestionCard | 'new' | null>(null)
  /** The card whose Delete asks "Delete this flashcard?" now. */
  const [confirming, setConfirming] = useState<string | null>(null)
  const [deleteFailed, setDeleteFailed] = useState(false)
  useEffect(() => {
    if (!online) return
    let cancelled = false
    setFailed(false)
    questionCardsApi.listCards(bookId).then(
      (c) => { if (!cancelled) setCards(c) },
      () => { if (!cancelled) setFailed(true) },
    )
    return () => { cancelled = true }
  }, [bookId, online])

  const saved = (card: QuestionCard) => {
    setCards((list) => (list?.some((c) => c.id === card.id) ? list.map((c) => (c.id === card.id ? card : c)) : [...(list ?? []), card]))
    setWriting(null)
  }
  const remove = async (id: string) => {
    setConfirming(null)
    setDeleteFailed(false)
    try {
      await questionCardsApi.deleteCard(id)
      setCards((list) => list?.filter((c) => c.id !== id) ?? null)
    } catch { setDeleteFailed(true) }
  }

  // A form that is open stays when the network goes: the typed text is not lost.
  if (!online && writing === null) return null
  const titleOf = new Map(chapters.map((c) => [c.key, c.title]))
  return (
    <section className="book-review book-cards" aria-labelledby="book-cards-title">
      <h2 id="book-cards-title" className="book-notes__title">{t('library.cards.title')}</h2>
      <p className="book-review__about">{t('library.cards.about')}</p>
      {writing !== null
        ? <CardForm key={writing === 'new' ? 'new' : writing.id} bookId={bookId} chapters={chapters} card={writing === 'new' ? null : writing} onSaved={saved} onCancel={() => setWriting(null)} />
        : <button type="button" className="book-notes__write" onClick={() => setWriting('new')}>{t('library.cards.add')}</button>}
      {deleteFailed && <p className="book-notes__error" role="alert">{t('library.cards.deleteFailed')}</p>}
      {failed && <p className="book-notes__error" role="alert">{t('library.cards.loadFailed')}</p>}
      {cards && cards.length > 0 && (
        <>
          {cards.some((c) => !c.retiredAt)
            ? <p><Link className="book-review__start" to={`${reviewPath}?book=${encodeURIComponent(bookId)}&cards=1`}>{t('library.cards.start')}</Link></p>
            : <p className="book-review__about">{t('library.cards.allKnown')}</p>}
          <ol className="book-insights__list">
            {cards.map((c) => (
              <li key={c.id} className="book-insights__item">
                <details className="book-checkpoint">
                  <summary className="book-checkpoint__summary">
                    {c.chapterKey && titleOf.has(c.chapterKey) && <span className="book-insights__scope">{titleOf.get(c.chapterKey)}</span>}
                    {c.source !== 'reader' && <span className="book-insights__source">{t('library.notes.assistant')}</span>}
                    <span className="book-insights__question book-cards__text">{c.question}</span>
                  </summary>
                  <p className="book-cards__text">{c.answer}</p>
                  {confirming === c.id ? (
                    <span role="group" aria-label={t('library.cards.deleteConfirm')} className="book-insights__confirm">
                      {t('library.cards.deleteConfirm')}
                      <button type="button" className="book-insights__action" onClick={() => remove(c.id)}>{t('library.notes.delete')}</button>
                      <button type="button" className="book-insights__action" onClick={() => setConfirming(null)}>{t('common.cancel')}</button>
                    </span>
                  ) : c !== writing && (
                    <span className="book-insights__confirm">
                      {/* One form at a time: Edit never throws away what is typed in the open one. */}
                      {writing === null && <button type="button" className="book-insights__action" onClick={() => setWriting(c)}>{t('library.notes.edit')}</button>}
                      <button type="button" className="book-insights__action" onClick={() => setConfirming(c.id)}>{t('library.notes.delete')}</button>
                    </span>
                  )}
                </details>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  )
}

function CardForm({ bookId, chapters, card, onSaved, onCancel }: {
  bookId: string
  chapters: Chapter[]
  card: QuestionCard | null
  onSaved: (card: QuestionCard) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  // One id for the form: Save again after a lost answer is the same card.
  const [id] = useState(() => card?.id ?? crypto.randomUUID())
  const [chapterKey, setChapterKey] = useState(card?.chapterKey ?? '')
  const [question, setQuestion] = useState(card?.question ?? '')
  const [answer, setAnswer] = useState(card?.answer ?? '')
  /** The revision this form edits; none: the card is new. */
  const [revision, setRevision] = useState(card?.revision)
  const [state, setState] = useState<'idle' | 'saving' | 'failed' | 'changed'>('idle')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setState('saving')
    try {
      onSaved(await questionCardsApi.saveCard(bookId, id, {
        chapterKey: chapterKey || null, question: question.trim(), answer: answer.trim(), expectedRevision: revision,
      }))
    } catch (err) {
      // Another device changed the card, or an earlier Save landed and its answer was lost. The text stays, and the
      // next Save writes over the stored card.
      const lost = syncApi.syncErrorOf(err)
      const stored = lost?.code === 'stale_revision' ? lost.revision : null
      if (stored) setRevision(stored)
      setState(stored ? 'changed' : 'failed')
    }
  }
  return (
    <form className="book-notes__form" onSubmit={submit}>
      <label className="book-notes__field">
        {t('library.cards.question')}
        <textarea value={question} onChange={(e) => setQuestion(e.target.value)} rows={2} maxLength={questionCardsApi.MAX_CARD_QUESTION} autoFocus />
      </label>
      <label className="book-notes__field">
        {t('library.cards.answer')}
        <textarea value={answer} onChange={(e) => setAnswer(e.target.value)} rows={4} maxLength={questionCardsApi.MAX_CARD_ANSWER} />
      </label>
      {chapters.length > 0 && (
        <label className="book-notes__field">
          {t('library.notes.about')}
          <select value={chapterKey} onChange={(e) => setChapterKey(e.target.value)}>
            <option value="">{t('library.notes.wholeBook')}</option>
            {/* A chapter that the current file does not have stays chosen until the reader changes it. */}
            {card?.chapterKey && !chapters.some((c) => c.key === card.chapterKey) && <option value={card.chapterKey}>{t('library.cards.oldChapter')}</option>}
            {chapters.map((c) => <option key={c.key} value={c.key}>{c.title}</option>)}
          </select>
        </label>
      )}
      {(state === 'failed' || state === 'changed') && (
        <p className="book-notes__error" role="alert">{t(state === 'changed' ? 'library.cards.changed' : 'library.cards.saveFailed')}</p>
      )}
      <div className="book-notes__form-actions">
        <button type="submit" className="book-notes__save press-main" disabled={state === 'saving' || !question.trim() || !answer.trim()}>{t('common.save')}</button>
        <button type="button" onClick={onCancel} disabled={state === 'saving'}>{t('common.cancel')}</button>
      </div>
    </form>
  )
}

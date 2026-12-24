import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { plural, type BookWord } from '@textstack/shared'
import { platform } from '../../platform'
import { useOnline } from '../../hooks/useOnline'
import { useTranslation } from '../../hooks/useTranslation'

/**
 * #2113: the Review tab of the book page: the saved words with an example in this book, and the way to their review.
 * Read when the tab opens, and again when the network is back.
 */
export function BookReview({ bookId, reviewPath }: { bookId: string; reviewPath: string }) {
  const { t } = useTranslation()
  const online = useOnline()
  const [words, setWords] = useState<BookWord[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let cancelled = false
    setFailed(false)
    platform.vocabulary.getBookWords(bookId).then(
      (w) => { if (!cancelled) setWords(w) },
      () => { if (!cancelled) setFailed(true) },
    )
    return () => { cancelled = true }
  }, [bookId, online])

  // The review itself needs the server, so words read before the network went are not enough.
  if (failed || !online) return <p className="book-tabs__empty">{t('library.review.offline')}</p>
  if (!words) return <p className="book-tabs__empty">{t('common.loading')}</p>
  if (words.length === 0) return <p className="book-tabs__empty">{t('library.review.empty')}</p>
  return (
    <section className="book-review" aria-labelledby="book-review-title">
      <h2 id="book-review-title" className="book-notes__title">{t('library.review.title')}</h2>
      <p className="book-review__about">{t('library.review.about')}</p>
      <p>{plural(words.length, t('library.review.word'), t('library.review.words'))}</p>
      {words.some((w) => !w.retired)
        ? <Link className="book-review__start" to={`${reviewPath}?book=${encodeURIComponent(bookId)}`}>{t('library.review.start')}</Link>
        : <p className="book-review__about">{t('library.review.allKnown')}</p>}
    </section>
  )
}

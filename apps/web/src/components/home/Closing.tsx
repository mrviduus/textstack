import { useTranslation } from '../../hooks/useTranslation'
import { AddBook } from './AddBook'

/** The last words of the page, and a second way to add a book. */
export function Closing() {
  const { t } = useTranslation()
  return (
    <section className="home-closing" aria-labelledby="home-closing-heading">
      <h2 className="home-heading" id="home-closing-heading">{t('home.closing.heading')}</h2>
      <p className="home-closing__text">{t('home.closing.text')}</p>
      <AddBook />
    </section>
  )
}

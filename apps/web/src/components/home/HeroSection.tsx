import { useTranslation } from '../../hooks/useTranslation'
import { LocalizedLink } from '../LocalizedLink'
import { AddBook } from './AddBook'
import { LivingSky } from './LivingSky'

export function HeroSection() {
  const { t } = useTranslation()

  return (
    <section className="home-sky" aria-labelledby="home-hero-title">
      <div className="home-hero">
        <div className="home-hero__copy">
          <h1 className="home-hero__title" id="home-hero-title">{t('home.hero.title')}</h1>
          <p className="home-hero__subline">{t('home.hero.subline')}</p>
          <p className="home-hero__description">{t('home.hero.description')}</p>
          <AddBook>
            <LocalizedLink to="/mcp" className="home-cta__link">{t('home.hero.connect')}</LocalizedLink>
          </AddBook>
        </div>
        <LivingSky />
      </div>
    </section>
  )
}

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

import { useTranslation } from '../../hooks/useTranslation'
import { openUpload } from '../../lib/openUpload'
import { PLAY_URL } from '../AndroidAppBanner'
import { LocalizedLink } from '../LocalizedLink'

/** Each step with the path of its line icon. The last one is a planet with its orbit and a satellite. */
const STEPS = [
  { key: 's1', icon: 'M6 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 3v18M13.5 9v6m-3-3h6' },
  { key: 's2', icon: 'M9 2.5h6a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2ZM10 5h4m-3 13h2' },
  { key: 's3', icon: 'M20 11a8 8 0 0 1-8 8H5l1.5-3A8 8 0 1 1 20 11ZM9 11h6m-3-3v6' },
  { key: 's4', icon: 'M4 12a5 5 0 1 0 10 0a5 5 0 1 0-10 0M2.45 16.59A8 4-35 1 0 15.55 7.41A8 4-35 1 0 2.45 16.59M16.5 5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0' },
]

export function HowItWorks() {
  const { t } = useTranslation()
  return (
    <section className="home-section" aria-labelledby="home-steps-heading">
      <h2 className="home-heading" id="home-steps-heading">{t('home.steps.heading')}</h2>
      <ul className="home-steps">
        {STEPS.map(({ key, icon }) => (
          <li key={key} className="home-steps__item">
            <svg className="home-steps__icon" viewBox="0 0 24 24" width="29" height="29" aria-hidden="true"><path d={icon} /></svg>
            <h3 className="home-steps__title">{t(`home.steps.${key}Title`)}</h3>
            <p className="home-steps__text">{t(`home.steps.${key}Text`)}</p>
            {key === 's1' && <button type="button" className="home-steps__action" onClick={openUpload}>{t('library.firstBook.upload')}</button>}
            {key === 's2' && <a className="home-steps__action" href={PLAY_URL} target="_blank" rel="noopener noreferrer">{t('home.steps.android')} ↗</a>}
            {key === 's3' && <LocalizedLink className="home-steps__action" to="/mcp">{t('home.steps.link')}</LocalizedLink>}
          </li>
        ))}
      </ul>
      <div className="home-cta">
        <LocalizedLink to="/library" className="home-cta__primary press-main">{t('home.hero.startReading')}</LocalizedLink>
      </div>
      <p className="home-free">{t('home.hero.free')}</p>
      <p className="home-steps__note">{t('home.steps.worksWith')}</p>
    </section>
  )
}

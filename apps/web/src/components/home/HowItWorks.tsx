import { useTranslation } from '../../hooks/useTranslation'
import { LocalizedLink } from '../LocalizedLink'
import { NativeLanguageChip } from './NativeLanguageChip'
import { PageSpecimen } from './PageSpecimen'

/** Each step with the path of its line icon. */
const STEPS = [
  { key: 's1', icon: 'M6 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 3v18M13.5 9v6m-3-3h6' },
  { key: 's2', icon: 'M9 2.5h6a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2ZM10 5h4m-3 13h2' },
  { key: 's3', icon: 'M20 11a8 8 0 0 1-8 8H5l1.5-3A8 8 0 1 1 20 11ZM9 11h6m-3-3v6' },
]
const TOOLS = ['tap', 'highlight', 'listen', 'review', 'stats'] as const
const ANSWERS = ['free', 'app', 'assistant', 'delete'] as const

export function HowItWorks() {
  const { t } = useTranslation()
  return (
    <section className="home-section" aria-labelledby="home-steps-heading">
      <h2 className="home-heading" id="home-steps-heading">{t('home.steps.heading')}</h2>
      <ol className="home-steps">
        {STEPS.map(({ key, icon }) => (
          <li key={key} className="home-steps__item">
            <svg className="home-steps__icon" viewBox="0 0 24 24" width="29" height="29" aria-hidden="true"><path d={icon} /></svg>
            <h3 className="home-steps__title">{t(`home.steps.${key}Title`)}</h3>
            <p className="home-steps__text">
              {t(`home.steps.${key}Text`)}
              {key === 's3' && <> <LocalizedLink to="/mcp">{t('home.steps.link')}</LocalizedLink></>}
            </p>
          </li>
        ))}
      </ol>
    </section>
  )
}

export function ReaderTools() {
  const { t } = useTranslation()
  return (
    <section className="home-band home-band--plain" aria-labelledby="home-tools-heading">
      <div className="home-section home-tools">
        <PageSpecimen />
        <div>
          <h2 className="home-heading" id="home-tools-heading">{t('home.tools.heading')}</h2>
          <p className="home-tools__intro">{t('home.tools.intro')}</p>
          <dl className="home-defs">
            {TOOLS.map(k => (
              <div key={k} className="home-defs__row">
                <dt>{t(`home.tools.${k}`)}</dt>
                <dd>
                  {t(`home.tools.${k}Text`)}
                  {k === 'tap' && <> {t('home.tools.yourLanguage')} <NativeLanguageChip /></>}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  )
}

export function ShortAnswers() {
  const { t } = useTranslation()
  return (
    <section className="home-band home-band--plain" aria-labelledby="home-answers-heading">
      <div className="home-section home-answers">
        <h2 className="home-heading" id="home-answers-heading">{t('home.answers.heading')}</h2>
        <dl className="home-defs">
          {ANSWERS.map(k => (
            <div key={k} className="home-defs__row">
              <dt>{t(`home.answers.${k}Q`)}</dt>
              <dd>{t(`home.answers.${k}A`)}</dd>
            </div>
          ))}
        </dl>
        <p className="home-answers__more">
          <a href="https://docs.textstack.app/help/">{t('home.answers.more')}</a>
        </p>
      </div>
    </section>
  )
}

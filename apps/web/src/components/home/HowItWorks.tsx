import { useTranslation } from '../../hooks/useTranslation'
import { useOnline } from '../../hooks/useOnline'
import { LocalizedLink } from '../LocalizedLink'
import { NativeLanguageChip } from './NativeLanguageChip'

const STEPS = ['s1', 's2', 's3'] as const
const TOOLS = ['tap', 'review', 'listen', 'highlight', 'stats'] as const
const ANSWERS = ['free', 'app', 'assistant', 'delete'] as const

/** The demo video, as on /mcp: no autoplay, no preload, online only, hidden if it fails to load. */
export function DemoVideo() {
  const { t } = useTranslation()
  const online = useOnline()
  if (!online) return null
  return (
    <figure className="home-demo">
      <video
        className="home-demo__video"
        src="https://textstack.app/media/chatgpt-demo.mp4"
        poster="https://textstack.app/media/chatgpt-demo-poster.jpg"
        controls
        muted
        playsInline
        preload="none"
        aria-label={t('mcp.demo')}
        onError={(e) => { e.currentTarget.closest('figure')?.setAttribute('hidden', '') }}
      />
      <figcaption className="home-demo__caption">{t('home.demo.caption')}</figcaption>
    </figure>
  )
}

export function HowItWorks() {
  const { t } = useTranslation()
  return (
    <section className="home-text" aria-labelledby="home-steps-heading">
      <h2 className="home-text__heading" id="home-steps-heading">{t('home.steps.heading')}</h2>
      <ol className="home-steps">
        {STEPS.map((s, i) => (
          <li key={s} className="home-steps__item">
            <span className="home-steps__number" aria-hidden="true">{i + 1}</span>
            <div>
              <h3 className="home-steps__title">{t(`home.steps.${s}Title`)}</h3>
              <p className="home-steps__text">
                {t(`home.steps.${s}Text`)}
                {s === 's3' && <> <LocalizedLink to="/mcp">{t('home.steps.link')}</LocalizedLink></>}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

export function ReaderTools() {
  const { t } = useTranslation()
  return (
    <section className="home-text" aria-labelledby="home-tools-heading">
      <h2 className="home-text__heading" id="home-tools-heading">{t('home.tools.heading')}</h2>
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
    </section>
  )
}

export function ShortAnswers() {
  const { t } = useTranslation()
  return (
    <section className="home-text" aria-labelledby="home-answers-heading">
      <h2 className="home-text__heading" id="home-answers-heading">{t('home.answers.heading')}</h2>
      <dl className="home-defs">
        {ANSWERS.map(k => (
          <div key={k} className="home-defs__row">
            <dt>{t(`home.answers.${k}Q`)}</dt>
            <dd>{t(`home.answers.${k}A`)}</dd>
          </div>
        ))}
      </dl>
      <p className="home-text__more">
        <a href="https://docs.textstack.app/help/">{t('home.answers.more')}</a>
      </p>
    </section>
  )
}

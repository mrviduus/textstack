import { useState } from 'react'
import { useOnline } from '../../hooks/useOnline'
import { useTranslation } from '../../hooks/useTranslation'

/** A page of the reading screen, drawn in HTML: a highlight, a tapped word and a note from the assistant. */
function PageSpecimen() {
  const { t } = useTranslation()
  return (
    <figure className="home-spec" aria-label={t('home.page.label')}>
      <div className="home-spec__page">
        <p className="home-spec__chapter">{t('home.page.chapter')}</p>
        <p className="home-spec__text">
          <mark className="home-spec__mark">
            {t('home.page.lead1')}{' '}
            <span className="home-spec__word">
              {t('home.page.word')}
              <span className="home-spec__popup" role="note">
                <strong>{t('home.page.word')}</strong>
                {t('home.page.popup')}
              </span>
            </span>
            {t('home.page.lead2')}
          </mark>{' '}
          {t('home.page.rest')}
        </p>
        <div className="home-spec__progress" aria-hidden="true"><span /></div>
        <p className="home-spec__meta">{t('home.page.progress')}</p>
      </div>
      <p className="home-spec__chat">
        <span className="home-spec__who">{t('home.page.assistant')}</span>
        {t('home.page.chat')}
      </p>
    </figure>
  )
}

/**
 * The app video: it plays muted in a loop. The drawn page takes its place offline, with reduced motion,
 * with Data Saver, or when the video fails to load.
 */
export function ReaderVideo() {
  const { t } = useTranslation()
  const online = useOnline()
  const [failed, setFailed] = useState(false)
  const [still] = useState(() => {
    const saveData = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData
    return Boolean(saveData || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  })
  if (!online || still || failed) return <PageSpecimen />
  return (
    <video
      className="home-reader-video"
      src="/media/app-demo.mp4"
      poster="/media/app-demo-poster.jpg"
      autoPlay
      muted
      loop
      playsInline
      aria-label={t('home.page.video')}
      onError={() => setFailed(true)}
    />
  )
}

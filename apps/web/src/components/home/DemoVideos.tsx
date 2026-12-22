import { useEffect, useRef, useState } from 'react'
import { useOnline } from '../../hooks/useOnline'
import { useTranslation } from '../../hooks/useTranslation'

/** A page of the reading screen, drawn in HTML: a highlight, a tapped word and a note from the assistant. */
export function PageSpecimen() {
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

/** Reduced motion or Data Saver: no video starts by itself. */
function wantsStill() {
  const saveData = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData
  return Boolean(saveData || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
}

/** A muted video with controls. It plays when half of it is on the screen and pauses when it leaves. */
function Video({ className, onError, ...media }: { className: string; src: string; poster: string; 'aria-label': string; onError: () => void }) {
  const ref = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    const video = ref.current
    if (!video || typeof IntersectionObserver === 'undefined' || wantsStill()) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) video.play().catch(() => {})
      else video.pause()
    }, { threshold: 0.5 })
    observer.observe(video)
    return () => observer.disconnect()
  }, [])

  return <video ref={ref} className={`home-demos__video ${className}`} controls muted loop playsInline preload="none" onError={onError} {...media} />
}

/**
 * The two demos. The drawn page takes the place of the reader video offline, with reduced motion, with Data Saver,
 * or when the video fails to load. The assistant demo is online only, and it goes away if it fails.
 */
export function DemoVideos() {
  const { t } = useTranslation()
  const online = useOnline()
  const [still] = useState(wantsStill)
  const [readerFailed, setReaderFailed] = useState(false)
  const [assistantFailed, setAssistantFailed] = useState(false)

  // A lost network can fail a video that loads. When the network is back, each video gets a new try.
  useEffect(() => {
    if (!online) return
    setReaderFailed(false)
    setAssistantFailed(false)
  }, [online])

  return (
    <section className="home-section home-demos" aria-labelledby="home-demos-heading">
      <h2 className="home-heading" id="home-demos-heading">{t('home.demo.heading')}</h2>
      <p className="home-demos__intro">{t('home.demo.intro')}</p>
      <div className="home-demos__pair">
        <div className="home-demos__item">
          {!online || still || readerFailed
            ? <PageSpecimen />
            : <Video
                className="home-demos__video--reader"
                src="/media/app-demo.mp4"
                poster="/media/app-demo-poster.jpg"
                aria-label={t('home.page.video')}
                onError={() => setReaderFailed(true)}
              />}
          <h3 className="home-demos__title">{t('home.demo.readerTitle')}</h3>
          <p className="home-demos__text">{t('home.demo.readerText')}</p>
        </div>
        {online && !assistantFailed && (
          <div className="home-demos__item">
            <Video
              className="home-demos__video--assistant"
              src="https://textstack.app/media/chatgpt-demo.mp4?v=2"
              poster="https://textstack.app/media/chatgpt-demo-poster.jpg?v=2"
              aria-label={t('mcp.demo')}
              onError={() => setAssistantFailed(true)}
            />
            <h3 className="home-demos__title">{t('home.demo.assistantTitle')}</h3>
            <p className="home-demos__text">{t('home.demo.assistantText')}</p>
          </div>
        )}
      </div>
    </section>
  )
}

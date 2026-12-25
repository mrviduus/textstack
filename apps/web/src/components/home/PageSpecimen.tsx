import { useState } from 'react'
import { useTranslation } from '../../hooks/useTranslation'
import { AddBook } from './AddBook'

/** What the visitor did last. The next button takes them one state further, and from the end to the start. */
const STATES = ['start', 'explained', 'highlighted', 'discussed', 'saved'] as const

/** A page of the reading screen that a visitor can try. The answers are written in advance: no request, nothing saved. */
export function PageSpecimen() {
  const { t } = useTranslation()
  const [at, setAt] = useState(0)
  const state = STATES[at]
  const marked = at >= 2
  const Sentence = marked ? 'mark' : 'span'
  const word = t('home.page.word')

  return (
    <figure className="home-spec" aria-label={t('home.page.label')} aria-live="polite">
      <div className="home-spec__page">
        <p className="home-spec__chapter">{t('home.page.chapter')}</p>
        <p className="home-spec__text">
          <Sentence className={marked ? 'home-spec__mark' : undefined}>
            {t('home.page.lead1')}{' '}
            {marked ? word : <button type="button" className="home-spec__word" onClick={() => setAt(1)}>{word}</button>}
            {state === 'explained' && (
              <span className="home-spec__popup" role="note">
                <strong>{word}</strong>
                {t('home.page.popup')}
              </span>
            )}
            {t('home.page.lead2')}
          </Sentence>{' '}
          {t('home.page.rest')}
        </p>
        <div className="home-spec__progress" aria-hidden="true"><span /></div>
        <p className="home-spec__meta">{t('home.page.progress')}</p>
      </div>
      <div className="home-spec__below">
        {state === 'discussed' ? (
          <>
            <p className="home-spec__chat home-spec__chat--reader">
              <span className="home-spec__who">{t('home.page.you')}</span>
              {t('home.page.question')}
            </p>
            <p className="home-spec__chat">
              <span className="home-spec__who">{t('home.page.assistant')}</span>
              {t('home.page.answer')}
            </p>
          </>
        ) : state === 'saved' ? (
          <p className="home-spec__note">
            <span className="home-spec__who">{t('home.page.savedTitle')}</span>
            {t('home.page.saved')}
          </p>
        ) : (
          <p className="home-spec__hint">{t(`home.page.${state}`)}</p>
        )}
        {/* Hidden, not removed: "Start again" during an upload must not lose its progress or its error. */}
        <div hidden={state !== 'saved'}><AddBook /></div>
        {/* One button for every state: the focus of a keyboard reader stays on it. */}
        <button type="button" className="home-spec__next" onClick={() => setAt((at + 1) % STATES.length)}>
          {t(`home.page.${state}Next`)}
        </button>
        <figcaption className="home-spec__meta">{t('home.page.example')}</figcaption>
      </div>
    </figure>
  )
}

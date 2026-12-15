import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from '../hooks/useTranslation'
import { NO_PLACE_YET } from '../platform/reader'

/**
 * The end-of-book block of the web V2 reader (#1266): host UI over the frame, never injected into the book.
 * The end of the main text on screen finishes the book by itself, as on a Kindle: once, when the block shows. If
 * that write fails, nothing is said and "Finish book" is offered; a click that fails says why, and the same button
 * tries again. One write at a time: a second click while it is in flight does nothing.
 */
export function FinishBook({ finished, onFinish, library }: { finished: boolean; onFinish: () => Promise<unknown>; library?: string }) {
  const { t } = useTranslation()
  const [state, setState] = useState<'idle' | 'saving' | 'failed' | 'noPlace'>('idle')
  // Not the state: two clicks in one tick both see the state before the re-render.
  const busy = useRef(false)
  const finish = (auto = false) => {
    if (busy.current) return
    busy.current = true
    setState('saving')
    onFinish().then(() => setState('idle'), (e: unknown) => {
      console.warn('[v2] finish book failed:', e)
      // No place saved yet (a book never moved in): say what to do, not a connection problem.
      setState(auto ? 'idle' : e instanceof Error && e.message === NO_PLACE_YET ? 'noPlace' : 'failed')
    }).finally(() => { busy.current = false })
  }
  // On mount only: a reset elsewhere while the block shows gives the button back, not another write.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (!finished) finish(true) }, [])
  if (finished) {
    return (
      <span role="status" data-testid="v2-finished">
        {t('v2Reader.finished')}{library && <> <Link to={library}>{t('v2Reader.backToLibrary')}</Link></>}
      </span>
    )
  }
  return (
    <span data-testid="v2-finish">
      {(state === 'failed' || state === 'noPlace') && <span role="alert">{t(state === 'noPlace' ? 'v2Reader.finishNoPlace' : 'v2Reader.finishFailed')} </span>}
      <button onClick={() => finish()} disabled={state === 'saving'}>
        {state === 'saving' ? t('v2Reader.finishing') : state === 'idle' ? t('v2Reader.finishBook') : t('v2Reader.retry')}
      </button>
    </span>
  )
}

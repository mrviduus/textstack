import { useEffect, useRef } from 'react'
import type { OpenState } from '../reader/ReaderHost'
import { finishScene, LATE_MS, sceneRuns, sceneText, showScene, stopScene } from './scene'

/**
 * The loading scene of a book that opens. A fast book shows none. The start scene of the Android app, when it is still on
 * the screen, becomes the book's: the reader sees one scene.
 */
export function useOpeningScene(state: OpenState | null, text: string, percent: number | null) {
  const line = useRef({ text, percent })
  line.current = { text, percent }
  useEffect(() => {
    if (!state) return
    if (state === 'open') return finishScene()
    if (state === 'failed') return stopScene()
    const show = () => {
      showScene({ book: true })
      sceneText(line.current.text, line.current.percent)
    }
    if (sceneRuns()) return show()
    const timer = setTimeout(show, LATE_MS)
    return () => clearTimeout(timer)
  }, [state])
  useEffect(() => sceneText(text, percent), [text, percent])
  // The reader left: nothing waits any more.
  useEffect(() => stopScene, [])
}

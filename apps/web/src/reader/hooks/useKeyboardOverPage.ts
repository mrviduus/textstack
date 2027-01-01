import { useEffect, type RefObject } from 'react'

const inField = () => document.activeElement?.matches('textarea, input') ?? false

/**
 * The phone's keyboard goes over the page of the book and does not resize it. The Android WebView gives the keyboard
 * a part of the window's height. A page of half the height has other page breaks: a turn went to the next small page,
 * and with the keyboard gone that place was on the page the reader had left. The frame keeps its height until the
 * window has its own again. A new width (the phone turns) is a new window.
 * ponytail: a split screen made smaller while the reader types is taken for the keyboard until the next new width or
 * full height; the Capacitor Keyboard plugin's events can tell the two apart.
 */
export function useKeyboardOverPage(frame: RefObject<HTMLElement | null>, touch: boolean) {
  useEffect(() => {
    if (!touch) return
    const el = frame.current
    let [width, height, over] = [innerWidth, innerHeight, false]
    const onResize = () => {
      over = innerWidth === width && innerHeight < height && (over || inField())
      if (!over) [width, height] = [innerWidth, innerHeight]
      // A flex item with a negative margin grows by it, below the window's edge.
      if (frame.current) frame.current.style.marginBottom = over ? `${innerHeight - height}px` : ''
    }
    addEventListener('resize', onResize)
    return () => {
      removeEventListener('resize', onResize)
      if (el) el.style.marginBottom = ''
    }
  }, [frame, touch])
}

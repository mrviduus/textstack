import { useEffect, useState } from 'react'

// The first turn plays once per app start. The header mounts again each time the reader leaves a book.
let introPlayed = false

/**
 * The Odyssey mark without its square, in the brand color of the theme. The shapes are those of tools/brand/odyssey.svg
 * (BrandMark.test.tsx compares them). The satellite makes one turn, then rests: styles/books.css.
 */
export function BrandMark() {
  const [turning, setTurning] = useState(() => !introPlayed)
  useEffect(() => { introPlayed = true }, [])
  return (
    <svg
      className={`brand-mark ${turning ? 'brand-mark--turning' : ''}`}
      viewBox="-52 -52 104 104"
      width="28"
      height="28"
      stroke="currentColor"
      fill="none"
      aria-hidden="true"
      onPointerEnter={(e) => { if (e.pointerType !== 'touch') setTurning(true) }}
      onAnimationEnd={() => setTurning(false)}
    >
      <circle r="29.333" strokeWidth="2" />
      <circle r="48" strokeWidth="1.067" opacity=".35" />
      <ellipse rx="60" ry="18.667" transform="rotate(-35)" strokeWidth="2.667" />
      <circle r="6" fill="currentColor" />
      <circle className="brand-mark__satellite" cx="44" cy="-30.667" r="5.333" fill="currentColor" />
    </svg>
  )
}

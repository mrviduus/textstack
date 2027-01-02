import { useId } from 'react'

/** The theme button's icon: a moon in the light theme; in the dark one the shadow leaves and the rays grow, and it is a sun. */
export function ThemeIcon({ sun }: { sun: boolean }) {
  const mask = `theme-icon-${useId().replace(/\W/g, '')}`
  return (
    <svg className={`theme-icon${sun ? ' theme-icon--sun' : ''}`} width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <mask id={mask}>
        <rect width="24" height="24" fill="#fff" />
        <circle className="theme-icon__shadow" cx="17" cy="8" r="7.5" fill="#000" />
      </mask>
      <circle className="theme-icon__disc" cx="12" cy="12" r="9" fill="currentColor" mask={`url(#${mask})`} />
      <path className="theme-icon__rays" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
        d="M12 1.5v2.5M12 20v2.5M1.5 12h2.5M20 12h2.5M4.6 4.6l1.7 1.7M17.7 17.7l1.7 1.7M4.6 19.4l1.7-1.7M17.7 6.3l1.7-1.7" />
    </svg>
  )
}

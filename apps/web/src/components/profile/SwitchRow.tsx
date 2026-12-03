import type { ReactNode } from 'react'

/** A profile row that is a switch: an icon, the label with a line under it, and the switch at the end. */
export function SwitchRow({ icon, label, sub, checked, busy, ariaLabel, onToggle }: {
  icon: string
  label: string
  sub: ReactNode
  checked: boolean
  busy: boolean
  ariaLabel?: string
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      className="profile-page__row"
      disabled={busy}
      onClick={onToggle}
    >
      <span className="material-icons-outlined" aria-hidden="true">{icon}</span>
      <span className="profile-page__row-label">
        {label}
        <span className="profile-page__row-sub">{sub}</span>
      </span>
      <span className={`profile-page__switch${checked ? ' active' : ''}`} aria-hidden="true" />
    </button>
  )
}

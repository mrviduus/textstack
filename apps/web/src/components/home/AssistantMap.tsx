import { useTranslation } from '../../hooks/useTranslation'

/** The six things a reader and their assistant share, in the order of the headline, clockwise from the top.
 *  The SVG puts each one on the ring at its angle; the phone list shows them in array order. */
const NODES = [
  { key: 'read', angle: -90 },
  { key: 'discuss', angle: -30 },
  { key: 'remember', angle: 30 },
  { key: 'reflect', angle: 90 },
  { key: 'learn', angle: 150 },
  { key: 'discover', angle: 210 },
] as const

const CX = 360
const CY = 225
const R = 150

/** Where the point sits on the ring, and where its label goes: outside the ring, away from the center. */
function place(angle: number) {
  const a = (angle * Math.PI) / 180
  const x = CX + R * Math.cos(a)
  const y = CY + R * Math.sin(a)
  if (angle === -90) return { x, y, lx: x, ly: y - 42, anchor: 'middle' as const }
  if (angle === 90) return { x, y, lx: x, ly: y + 30, anchor: 'middle' as const }
  const right = Math.cos(a) > 0
  return { x, y, lx: x + (right ? 18 : -18), ly: y - 4, anchor: right ? ('start' as const) : ('end' as const) }
}

export function AssistantMap() {
  const { t } = useTranslation()

  return (
    <section className="home-map" aria-labelledby="home-map-center">
      <svg className="home-map__svg" viewBox="0 0 720 450" aria-hidden="true">
        <circle className="home-map__ring" cx={CX} cy={CY} r={R} />
        <text className="home-map__center" x={CX} y={CY - 2} textAnchor="middle">{t('home.map.center')}</text>
        <text className="home-map__center-sub" x={CX} y={CY + 22} textAnchor="middle">{t('home.map.centerSub')}</text>
        {NODES.map(n => {
          const p = place(n.angle)
          return (
            <g key={n.key}>
              <circle className="home-map__dot" cx={p.x} cy={p.y} r={6} />
              <text className="home-map__title" x={p.lx} y={p.ly} textAnchor={p.anchor}>{t(`home.map.${n.key}`)}</text>
              <text className="home-map__sub" x={p.lx} y={p.ly + 19} textAnchor={p.anchor}>{t(`home.map.${n.key}Sub`)}</text>
            </g>
          )
        })}
      </svg>

      {/* The accessible version on desktop, the visible layout on a phone. */}
      <p className="home-map__pill" id="home-map-center">
        {t('home.map.center')} {t('home.map.centerSub')}
      </p>
      <ul className="home-map__list">
        {NODES.map(n => (
          <li key={n.key} className="home-map__item">
            <strong>{t(`home.map.${n.key}`)}</strong>
            <span>{t(`home.map.${n.key}Sub`)}</span>
          </li>
        ))}
      </ul>

      <p className="home-map__caption">{t('home.map.caption')}</p>
      <p className="home-map__works">{t('home.map.worksWith')}</p>
    </section>
  )
}

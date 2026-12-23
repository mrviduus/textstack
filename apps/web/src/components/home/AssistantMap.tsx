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

const CX = 280
const CY = 230
const R = 138

/** Where the point sits on the ring, and where its label goes: outside the ring, away from the center. */
function place(angle: number) {
  const a = (angle * Math.PI) / 180
  const x = CX + R * Math.cos(a)
  const y = CY + R * Math.sin(a)
  if (angle === -90) return { x, y, lx: x, ly: y - 40, anchor: 'middle' as const }
  if (angle === 90) return { x, y, lx: x, ly: y + 30, anchor: 'middle' as const }
  const right = Math.cos(a) > 0
  return { x, y, lx: x + (right ? 18 : -18), ly: y - 4, anchor: right ? ('start' as const) : ('end' as const) }
}

const PLACES = NODES.map(n => ({ key: n.key, ...place(n.angle) }))

/** The six things as a constellation around TextStack. */
export function AssistantMap() {
  const { t } = useTranslation()

  return (
    <section className="home-band" aria-labelledby="home-map-heading">
      <div className="home-section home-map">
        <div className="home-map__copy">
          <h2 className="home-heading" id="home-map-heading">{t('home.map.heading')}</h2>
          <p>{t('home.map.text')}</p>
          <p>{t('home.map.caption')}</p>
          <p className="home-map__works">{t('home.map.worksWith')}</p>
        </div>

        <svg className="home-map__svg" viewBox="0 20 560 417" aria-hidden="true">
          <circle className="home-map__ring" cx={CX} cy={CY} r={R} />
          <circle className="home-map__ring" cx={CX} cy={CY} r={91} strokeDasharray="2 7" />
          <polygon className="home-map__line" points={PLACES.map(p => `${p.x},${p.y}`).join(' ')} />
          <text className="home-map__center" x={CX} y={CY - 4} textAnchor="middle">{t('home.map.center')}</text>
          <text className="home-map__sub" x={CX} y={CY + 20} textAnchor="middle">{t('home.map.centerSub')}</text>
          {PLACES.map(p => (
            <g key={p.key}>
              <circle className="home-map__dot" cx={p.x} cy={p.y} r={5} />
              <text className="home-map__title" x={p.lx} y={p.ly} textAnchor={p.anchor}>{t(`home.map.${p.key}`)}</text>
              <text className="home-map__sub" x={p.lx} y={p.ly + 19} textAnchor={p.anchor}>{t(`home.map.${p.key}Sub`)}</text>
            </g>
          ))}
        </svg>

        {/* The accessible version on desktop, the visible layout on a phone. */}
        <ul className="home-map__list">
          {NODES.map(n => (
            <li key={n.key} className="home-map__item">
              <strong>{t(`home.map.${n.key}`)}</strong>
              <span>{t(`home.map.${n.key}Sub`)}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

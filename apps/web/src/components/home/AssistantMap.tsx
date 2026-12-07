import { useTranslation } from '../../hooks/useTranslation'

/** The six things a reader and their assistant share, in the order of the headline.
 *  The SVG places each one at x/y; the phone list shows them in array order. */
const NODES = [
  { key: 'read', x: 16, y: 40 },
  { key: 'discuss', x: 528, y: 196 },
  { key: 'remember', x: 528, y: 352 },
  { key: 'reflect', x: 528, y: 40 },
  { key: 'learn', x: 16, y: 352 },
  { key: 'discover', x: 16, y: 196 },
] as const

const W = 176
const H = 68
const CX = 360
const CY = 230
const R = 84

/** The thread runs from the box's inner edge to the circle's edge. */
function thread(x: number, y: number) {
  const bx = x < CX ? x + W : x
  const by = y + H / 2
  const a = Math.atan2(by - CY, bx - CX)
  return { x1: bx, y1: by, x2: CX + R * Math.cos(a), y2: CY + R * Math.sin(a) }
}

export function AssistantMap() {
  const { t } = useTranslation()

  return (
    <section className="home-map" aria-labelledby="home-map-center">
      <svg className="home-map__svg" viewBox="0 0 720 460" aria-hidden="true">
        {NODES.map(n => <line key={n.key} className="home-map__thread" {...thread(n.x, n.y)} />)}
        <circle className="home-map__ring" cx={CX} cy={CY} r={R} />
        <text className="home-map__center" x={CX} y={CY - 2} textAnchor="middle">{t('home.map.center')}</text>
        <text className="home-map__center-sub" x={CX} y={CY + 22} textAnchor="middle">{t('home.map.centerSub')}</text>
        {NODES.map(n => (
          <g key={n.key}>
            <rect className="home-map__box" x={n.x} y={n.y} width={W} height={H} rx={14} />
            <text className="home-map__title" x={n.x + 18} y={n.y + 29}>{t(`home.map.${n.key}`)}</text>
            <text className="home-map__sub" x={n.x + 18} y={n.y + 51}>{t(`home.map.${n.key}Sub`)}</text>
          </g>
        ))}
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

/** The drawing of the galaxy: canvas only, no React and no DOM. Galaxy.tsx says what to draw and when. */

/** A point of a scene, in percent of its width and height. The buttons of Galaxy.tsx stand on the same points. */
export type Point = readonly [x: number, y: number]
export const LEVELS = ['library', 'shelf', 'book'] as const
export const POINTS: Record<typeof LEVELS[number], readonly Point[]> = {
  library: [[16, 24], [61, 22], [56, 78], [13, 72], [47, 49]],
  shelf: [[26, 34], [65, 28], [61, 75]],
  book: [[24, 32], [66, 29], [61, 76]],
}

/** What the visitor looks at: the level (0 library, 1 shelf, 2 book), and the point that is lit. */
export interface Place { level: number; point: number }

const TURN = Math.PI * 2

/** A fixed seed gives the same sky at each visit. */
let seed = 12345
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const four = () => [random(), random(), random(), random()]
const BACKDROP = Array.from({ length: 220 }, four)
/** Three arms: the distance from the middle, the angle, the brightness and the size of each star. */
const GALAXY = Array.from({ length: 950 }, () => {
  const r = Math.pow(random(), 0.82) * 0.46
  return [r, r * 17 + Math.floor(random() * 3) * TURN / 3 + (random() - 0.5) * 0.9, random(), random()]
})
/** The grains of a planet, from -1 to 1. Those outside the disc are not kept. */
const SURFACE = Array.from({ length: 1700 }, four)
  .map(([u, v, a, b]) => [u * 2 - 1, v * 2 - 1, a, b])
  .filter(([x, y]) => x * x + y * y <= 1)
const CRATERS = Array.from({ length: 9 }, () => [(random() - 0.5) * 1.25, (random() - 0.5) * 1.25, 0.045 + random() * 0.12])

type Ctx = CanvasRenderingContext2D

function disc(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, TURN)
}

function glow(ctx: Ctx, x: number, y: number, r: number) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r)
  g.addColorStop(0, '#d9f6dfaa')
  g.addColorStop(0.19, '#a5dfbc39')
  g.addColorStop(1, '#a5dfbc00')
  ctx.fillStyle = g
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r)
}

function orbit(ctx: Ctx, x: number, y: number, rx: number, ry: number, tilt: number, alpha: number, end = TURN) {
  ctx.strokeStyle = `rgba(159,211,179,${alpha})`
  ctx.lineWidth = 0.8
  ctx.beginPath()
  ctx.ellipse(x, y, rx, ry, tilt, 0, end)
  ctx.stroke()
}

function planet(ctx: Ctx, x: number, y: number, r: number, time: number, sand: boolean) {
  ctx.save()
  disc(ctx, x, y, r)
  ctx.clip()
  const g = ctx.createRadialGradient(x - r * 0.48, y - r * 0.62, r * 0.07, x + r * 0.14, y + r * 0.13, r * 1.12)
  g.addColorStop(0, sand ? '#d1c7a0' : '#b4cab6')
  g.addColorStop(0.38, sand ? '#776f52' : '#557d65')
  g.addColorStop(0.76, '#223b2c')
  g.addColorStop(1, '#0b1810')
  ctx.fillStyle = g
  ctx.fillRect(x - r, y - r, 2 * r, 2 * r)
  // A small planet has fewer grains: they would stand on each other.
  const count = Math.min(SURFACE.length, Math.ceil(r * 14))
  for (let i = 0; i < count; i++) {
    const [u, v, a, b] = SURFACE[i]
    const wave = Math.sin(v * 17.5 + Math.sin(u * 5 + time * 0.00009) * 2 + (sand ? 2 : 0)) * 0.5 + 0.5
    ctx.fillStyle = a > 0.5 ? `rgba(215,238,211,${wave * 0.14 * a})` : `rgba(4,15,9,${0.12 + b * 0.23})`
    const size = Math.max(0.55, r / 95) * (1 + b)
    ctx.fillRect(x + u * r, y + v * r, size, size)
  }
  if (!sand) {
    ctx.strokeStyle = '#c8e0c34a'
    ctx.fillStyle = '#152a1e40'
    for (const [cx, cy, cr] of CRATERS) {
      ctx.beginPath()
      ctx.ellipse(x + cx * r, y + cy * r, cr * r, cr * r * 0.85, 0, 0, TURN)
      ctx.stroke()
      ctx.fill()
    }
  }
  ctx.restore()
  disc(ctx, x, y, r)
  ctx.strokeStyle = '#aadac02b'
  ctx.stroke()
}

/** One level. `alpha`, `zoom` and the pan are the camera while it flies. */
function scene(ctx: Ctx, level: number, w: number, h: number, time: number, alpha: number, zoom: number, panX = 0, panY = 0) {
  const x = w * 0.47
  const y = h * 0.5
  const r = Math.min(w, h) * 0.29
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.translate(w / 2 + panX, h / 2 + panY)
  ctx.scale(zoom, zoom)
  ctx.translate(-w / 2, -h / 2)
  if (LEVELS[level] === 'library') {
    ctx.translate(x, y)
    ctx.rotate(-0.37)
    glow(ctx, 0, 0, r * 0.6)
    const size = Math.min(w * 1.12, h * 1.95)
    for (const [distance, angle, bright, big] of GALAXY) {
      const turned = angle + time * 0.000065
      ctx.fillStyle = `rgba(178,223,194,${0.12 + bright * 0.62 + 0.055 * Math.sin(time * 0.0015 + angle * 7)})`
      disc(ctx, distance * size * Math.cos(turned), distance * size * Math.sin(turned) * 0.46, 0.4 + big * 1.25)
      ctx.fill()
    }
  } else if (LEVELS[level] === 'shelf') {
    for (let i = 1; i <= 4; i++) orbit(ctx, x, y, r * (0.55 + i * 0.42), r * (0.25 + i * 0.21), -0.39, 0.17)
    glow(ctx, x, y, r * 0.72)
    planet(ctx, x, y, r * 0.33, time, true)
    POINTS.shelf.forEach(([px, py], i) => planet(ctx, w * px / 100, h * py / 100, r * (0.26 + i * 0.04), time, i === 1))
  } else {
    orbit(ctx, x, y, r * 1.64, r * 0.62, -0.48, 0.42)
    orbit(ctx, x, y, r * 1.43, r * 1.43, 0, 0.13)
    planet(ctx, x, y, r * 0.83, time, true)
    // The near half of the ring, over the planet.
    orbit(ctx, x, y, r * 1.64, r * 0.62, -0.48, 0.6, Math.PI)
    ctx.fillStyle = '#e1f3db'
    disc(ctx, x + Math.cos(time * 0.00017) * r * 1.35, y + Math.sin(time * 0.00017) * r * 0.56, 3)
    ctx.fill()
  }
  ctx.restore()
}

/**
 * One frame. `time`: the milliseconds that the galaxy moved until now. `flight`: how much of the flight from `from` to
 * `at` is done, 0 to 1. On the way in, the camera goes to the point that the visitor chose.
 */
export function drawGalaxy(ctx: Ctx, w: number, h: number, time: number, at: Place, from: Place | null, flight: number) {
  ctx.clearRect(0, 0, w, h)
  for (const [x, y, r, a] of BACKDROP) {
    ctx.fillStyle = `rgba(192,225,203,${0.13 + a * 0.5})`
    disc(ctx, x * w, y * h, 0.3 + r * 0.85)
    ctx.fill()
  }
  if (from && flight < 1) {
    const ease = (1 - Math.cos(Math.PI * flight)) / 2
    const inward = at.level > from.level
    const [px, py] = POINTS[LEVELS[from.level]][from.point]
    scene(ctx, from.level, w, h, time, 1 - ease, inward ? 1 + 0.62 * ease : 1 - 0.2 * ease,
      inward ? w * (0.5 - px / 100) * ease * 0.68 : 0, inward ? h * (0.5 - py / 100) * ease * 0.68 : 0)
    scene(ctx, at.level, w, h, time, ease, inward ? 0.88 + 0.12 * ease : 1.18 - 0.18 * ease)
  } else {
    scene(ctx, at.level, w, h, time, 1, 1)
  }
  const [px, py] = POINTS[LEVELS[at.level]][at.point]
  ctx.save()
  ctx.globalAlpha = flight
  glow(ctx, w * px / 100, h * py / 100, 28)
  ctx.strokeStyle = '#a5dfbc50'
  ctx.lineWidth = 0.7
  ctx.beginPath()
  ctx.moveTo(w * px / 100, h * py / 100)
  ctx.lineTo(w * 0.47, h * 0.5)
  ctx.stroke()
  ctx.restore()
}

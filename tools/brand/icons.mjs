#!/usr/bin/env node
// Makes the icon files of each platform from the one master: tools/brand/odyssey.svg (the Odyssey mark, approved by
// the owner, #2023). Never edit an output by hand: change the master or this script, run it again, commit the files.
//
//   pnpm -C apps/web exec node ../../tools/brand/icons.mjs
//
// Chromium (Playwright, from apps/web) draws the SVG. ImageMagick (`magick`) writes the ICO and removes the alpha
// channel of the opaque icons. ImageMagick's own SVG renderer draws this mark wrong, so it never reads the SVG.
// It is a local tool: CI checks the outputs (apps/web/src/__tests__/brandIcons.test.ts), not this script.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = new URL('../../', import.meta.url).pathname
const { chromium } = createRequire(join(root, 'apps/web/package.json'))('@playwright/test')
const master = readFileSync(join(root, 'tools/brand/odyssey.svg'), 'utf8')

/** The mark as supplied: the rounded square. */
const rounded = master.replace(/\s*width="[^"]*"/, '')
/** The same mark on a full square: for a platform that cuts its own shape (iOS, a maskable icon, Play). */
const square = rounded.replace(/\s*rx="[^"]*"/, '')
/** The orbits only, with no square: on a background of the square's color. */
const art = rounded.replace(/<rect[^>]*\/>/, '')
/** The orbits, cut close: for a header. */
const mark = art.replace('viewBox="0 0 160 160"', 'viewBox="28 28 104 104" width="28" height="28"')
const SQUARE_COLOR = /<rect[^>]*fill="(#[0-9A-Fa-f]{6})"/.exec(master)[1]

const web = join(root, 'apps/web/public')
// [file, svg, size, opaque]. An opaque icon has no alpha channel at all.
const PNGS = [
  [`${web}/favicon-96x96.png`, rounded, 96, false],
  [`${web}/apple-touch-icon.png`, square, 180, true],
  [`${web}/web-app-manifest-192x192.png`, rounded, 192, false],
  [`${web}/web-app-manifest-512x512.png`, rounded, 512, false],
  [`${web}/maskable-192x192.png`, square, 192, true],
  [`${web}/maskable-512x512.png`, square, 512, true],
  [join(root, 'backend/src/Ai/TextStack.Ai.Mcp/icon.png'), rounded, 512, false],
]
// Android 7 (API 24–25) has no adaptive icon: a square icon and a round one at each density (#2027).
const RES = join(root, 'apps/android/android/app/src/main/res')
const circle = rounded.replace(/rx="[^"]*"/, 'rx="80"')
for (const [density, px] of Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 })) {
  PNGS.push([`${RES}/mipmap-${density}/ic_launcher.png`, rounded, px, false])
  PNGS.push([`${RES}/mipmap-${density}/ic_launcher_round.png`, circle, px, false])
}
// The browser extension (#2028). Chrome's 128 icon has 16 px of transparent padding: 96 px of art.
const EXT = join(root, 'apps/browser-extension/icons')
for (const px of [16, 32, 48]) PNGS.push([`${EXT}/icon-${px}.png`, rounded, px, false])
PNGS.push([`${EXT}/icon-128.png`, rounded.replace('viewBox="0 0 160 160"', 'viewBox="-26.667 -26.667 213.333 213.333"'), 128, false])
const ICO = [`${web}/favicon.ico`, rounded, [16, 32, 48]]
const SVGS = [
  [`${web}/favicon.svg`, rounded],
  [join(root, 'apps/admin/public/favicon/favicon.svg'), rounded], // #2029
  [join(root, 'tools/docs-site/public/favicon.svg'), rounded],
  // The header of the docs site (#2059): the orbits in the brand color of each theme, cut as in BrandMark.tsx.
  [join(root, 'tools/docs-site/src/mark-dark.svg'), mark],
  [join(root, 'tools/docs-site/src/mark-light.svg'), mark.replaceAll('#A5DFBC', '#236447')],
]
// The link preview (#2026): the orbits and the wordmark (the app's serif, as in the header) on the square's color.
const font = join(root, 'apps/web/src/assets/fonts/TextStack-Regular.woff2')
const PREVIEW = [`${web}/og-image.png`, `<style>
  @font-face { font-family: TextStack; src: url('file://${font}') format('woff2'); }
  body { margin: 0; width: 1200px; height: 630px; background: ${SQUARE_COLOR}; display: flex; align-items: center;
    justify-content: center; gap: 40px; }
  span { font: 400 120px TextStack, Georgia, serif; letter-spacing: -0.02em; color: #F0F2EF; }
</style>${art.replace('<svg ', '<svg width="300" height="300" ')}<span>TextStack</span>`]
// The banner of the GitHub README (#2059): the link preview's dark sky, wide, with the tagline. It has its own background
// and rounded corners, so one file is right in the light and the dark theme. The type is large: a phone shows it at 30%.
const star = ([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`
const lines = [ // constellations, as on the landing page
  [[760, 92, 3], [826, 50, 4], [888, 98, 3], [866, 160, 3.4]],
  [[1120, 330, 3], [1176, 282, 3.6], [1226, 326, 3]],
]
const dots = [[70, 60, 1.6], [214, 36, 1.2], [392, 70, 1.8], [560, 40, 1.3], [668, 140, 1.5], [716, 300, 1.4], [640, 356, 1.8],
  [420, 350, 1.2], [180, 364, 1.6], [48, 300, 1.3], [1010, 34, 1.5], [1150, 70, 1.8], [1232, 130, 1.3], [1246, 220, 1.6], [800, 352, 1.6]]
const BANNER = [join(root, 'docs/assets/readme-banner.png'), `<style>
  @font-face { font-family: TextStack; src: url('file://${font}') format('woff2'); }
  body { margin: 0; }
  main { position: relative; width: 1280px; height: 400px; border-radius: 24px; background: ${SQUARE_COLOR}; overflow: hidden; }
  main > svg { position: absolute; }
  div { position: absolute; left: 84px; top: 92px; font: 400 132px/1 TextStack, Georgia, serif; letter-spacing: -0.02em; color: #F0F2EF; }
  p { margin: 28px 0 0; font-size: 54px; letter-spacing: -0.01em; color: #A5DFBC; }
</style><main><svg width="1280" height="400" fill="#A5DFBC"><g opacity=".5">${dots.map(star).join('')}</g>
  ${lines.map((l) => `<g opacity=".4"><polyline fill="none" stroke="#A5DFBC" points="${l.map(([x, y]) => `${x},${y}`).join(' ')}"/>${l.map(star).join('')}</g>`).join('')}</svg>
  ${art.replace('<svg ', '<svg width="400" height="400" style="left:810px;top:0" ')}<div>TextStack<p>Beyond the last page.</p></div></main>`]

const magick = (...args) => execFileSync('magick', args, { stdio: 'inherit' })
const browser = await chromium.launch()
const tmp = mkdtempSync(join(tmpdir(), 'brand-'))
try {
  const page = await browser.newPage()
  const draw = async (svg, size, file) => {
    await page.setViewportSize({ width: size, height: size })
    await page.setContent(`<body style="margin:0">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body>`)
    await page.locator('svg').screenshot({ path: file, omitBackground: true })
  }
  for (const [file, svg, size, opaque] of PNGS) {
    const raw = join(tmp, 'raw.png')
    await draw(svg, size, raw)
    // -strip: no time stamp, so the same master gives the same bytes.
    magick(raw, ...(opaque ? ['-alpha', 'off', '-define', 'png:color-type=2'] : []), '-strip', file)
  }
  const [ico, svg, sizes] = ICO
  const parts = []
  for (const size of sizes) {
    parts.push(join(tmp, `${size}.png`))
    await draw(svg, size, parts.at(-1))
  }
  magick(...parts, ico)
  for (const [file, svg] of SVGS) writeFileSync(file, `${svg.trim()}\n`)
  const [preview, body] = PREVIEW
  await page.setViewportSize({ width: 1200, height: 630 })
  // A file:// page, so the page may load the font file.
  writeFileSync(join(tmp, 'preview.html'), body)
  await page.goto(`file://${join(tmp, 'preview.html')}`)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: join(tmp, 'raw.png') })
  magick(join(tmp, 'raw.png'), '-alpha', 'off', '-define', 'png:color-type=2', '-strip', preview)
  const [banner, html] = BANNER
  const wide = await browser.newPage({ viewport: { width: 1280, height: 400 }, deviceScaleFactor: 2 })
  writeFileSync(join(tmp, 'banner.html'), html)
  await wide.goto(`file://${join(tmp, 'banner.html')}`)
  await wide.evaluate(() => document.fonts.ready)
  await wide.screenshot({ path: join(tmp, 'raw.png'), omitBackground: true })
  magick(join(tmp, 'raw.png'), '-strip', banner)
} finally {
  await browser.close()
  rmSync(tmp, { recursive: true })
}
console.log(`[brand] ${PNGS.length + 2} PNG, 1 ICO, ${SVGS.length} SVG from tools/brand/odyssey.svg`)

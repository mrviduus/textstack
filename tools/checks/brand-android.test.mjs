// #2027: the Android app shows the Odyssey mark (tools/brand/odyssey.svg) on the launcher and the splash, in the
// app's colors. The window and the splash take the page color of each theme, so a dark phone never starts on a
// white screen.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const RES = 'apps/android/android/app/src/main/res'
const color = (file, name) => new RegExp(`<color name="${name}">(#[0-9A-Fa-f]{6})</color>`).exec(read(`${RES}/${file}`))?.[1]
const theme = read('apps/web/src/styles/theme.css')
const token = (name, dark) => new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})`).exec(theme.split('html.dark')[dark ? 1 : 0])?.[1]
const master = read('tools/brand/odyssey.svg')
const [square, orbit] = [/<rect[^>]*fill="(#[0-9A-Fa-f]{6})"/.exec(master)[1], /stroke="(#[0-9A-Fa-f]{6})"/.exec(master)[1]]

/** Width and height of a PNG (its IHDR chunk). */
const size = (path) => {
  const bytes = readFileSync(new URL(`../../${path}`, import.meta.url))
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
}

describe('Android brand', () => {
  it('the adaptive icon is the mark: its square color behind, the orbits in front and as the themed icon', () => {
    for (const name of ['ic_launcher', 'ic_launcher_round']) {
      const xml = read(`${RES}/mipmap-anydpi-v26/${name}.xml`)
      expect(xml).toContain('<background android:drawable="@color/ic_launcher_background"/>')
      expect(xml).toContain('<foreground android:drawable="@drawable/ic_launcher_foreground"/>')
      expect(xml).toContain('<monochrome android:drawable="@drawable/ic_launcher_foreground"/>')
    }
    expect(color('values/ic_launcher_background.xml', 'ic_launcher_background')).toBe(square)
    const vector = read(`${RES}/drawable/ic_launcher_foreground.xml`)
    expect(vector).toContain('android:viewportWidth="108"')
    expect(vector.match(/#[0-9A-Fa-f]{6}/g).every((c) => c.toUpperCase() === orbit.toUpperCase())).toBe(true)
  })

  it('a phone with Android 7 gets the legacy icons, square and round, at each density', () => {
    const DENSITIES = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 }
    for (const [density, px] of Object.entries(DENSITIES)) {
      for (const name of ['ic_launcher', 'ic_launcher_round']) expect(size(`${RES}/mipmap-${density}/${name}.png`)).toEqual([px, px])
    }
  })

  it('the splash and the window take the page color of each theme; the icon on the splash has its square color', () => {
    expect(color('values/colors.xml', 'page_background')).toBe(token('--color-bg'))
    expect(color('values-night/colors.xml', 'page_background')).toBe(token('--color-bg', true))
    const styles = read(`${RES}/values/styles.xml`)
    // core-splashscreen draws the icon's background color only under this parent.
    expect(styles).toContain('<style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen.IconBackground">')
    expect(styles).toContain('<item name="windowSplashScreenBackground">@color/page_background</item>')
    expect(styles).toContain('<item name="windowSplashScreenAnimatedIcon">@drawable/ic_launcher_foreground</item>')
    expect(styles).toContain('<item name="windowSplashScreenIconBackgroundColor">@color/ic_launcher_background</item>')
  })

  it('a notification has the app accent', () => {
    const accent = token('--color-brand')
    expect(color('values/colors.xml', 'notification_accent')).toBe(accent)
    expect(read('apps/android/capacitor.config.ts')).toContain(`iconColor: '${accent}'`)
  })
})

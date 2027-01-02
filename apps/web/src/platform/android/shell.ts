// The shell's own plugin (apps/android `ShellPlugin.java`): what no Capacitor plugin does. Registered once, here.
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import type { AppUpdate } from '..'

export const Shell = registerPlugin<{
  setBarsBackground(rgb: { r: number; g: number; b: number }): Promise<void>
  /** `on`: false while the reader is on the screen; then book text gets no system text menu (#1854). */
  setSystemTextMenu(options: { on: boolean }): Promise<void>
  /** `under`: the WebView takes the whole screen. The answer: `under` as it is now (false on an Android that cannot), the bars' sizes in CSS pixels. */
  setUnderBars(options: { under: boolean }): Promise<{ under: boolean; top: number; right: number; bottom: number; left: number }>
  /** The area of the side menu's handle at the right edge, in CSS pixels: there a swipe is not Android's Back. `height` 0: none. */
  setEdgeHandle(area: { top: number; width: number; height: number }): Promise<void>
  /**
   * `moved`: the Expo app's database was copied now (`counts`: its rows by table; `damaged`: what SQLite said
   * of a database it could not check, moved as it is); `fromExpo`: now or at an earlier launch.
   */
  moveExpoDatabase(): Promise<{ moved: boolean; fromExpo: boolean; counts?: Record<string, number>; damaged?: string }>
  /** The values of `keys` in the Expo app's AsyncStorage; a key it does not hold is not in the answer. */
  expoStoredKeys(options: { keys: string[] }): Promise<{ values: Record<string, string> }>
  /** Opens the system's list of apps for `text`. `title`: the subject, for an app that has one. */
  share(options: { title?: string; text: string }): Promise<void>
  /** The live updates: the APK's native level, and `signed`: the APK has the key that checks a bundle. */
  nativeLevel(): Promise<{ level: number; signed: boolean }>
  /** What Play says of a newer version of the app. Rejects when Play gives no answer. */
  appUpdate(): Promise<AppUpdate>
  /** Play asks the reader, then downloads. Resolves at the answer, also a "no". */
  startAppUpdate(): Promise<void>
  /** Installs the version that is ready; the app restarts. */
  finishAppUpdate(): Promise<void>
  /** The download goes on. The event has no version. */
  addListener(event: 'appUpdate', handler: (e: Pick<AppUpdate, 'state'>) => void): Promise<PluginListenerHandle>
}>('Shell')

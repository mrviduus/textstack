// A newer version of the app in Play (ShellPlugin.java, Play's in-app updates). A web change comes as a live update
// (liveUpdate.ts); this is for a release with new native code, which only Play can install.
import { App } from '@capacitor/app'
import type { AppUpdate, Platform } from '..'
import { Shell } from './shell'

export const appUpdate: NonNullable<Platform['appUpdate']> = {
  watch(handler) {
    let stopped = false
    let last: AppUpdate = { state: 'none', version: 0 }
    const tell = (next: Partial<AppUpdate>) => {
      if (stopped) return
      last = { ...last, ...next }
      handler(last)
    }
    // An event that comes while Play answers is newer than the answer. No answer (no network) changes nothing.
    let events = 0
    const ask = () => {
      const before = events
      void Shell.appUpdate().then((now) => tell(before === events ? now : { version: now.version }), () => {})
    }
    ask()
    const listeners = [Shell.addListener('appUpdate', (e) => { events++; tell(e) }), App.addListener('resume', ask)]
    return () => {
      stopped = true
      for (const l of listeners) void l.then((h) => h.remove(), () => {})
    }
  },
  start: () => Shell.startAppUpdate(),
  restart: () => Shell.finishAppUpdate(),
}

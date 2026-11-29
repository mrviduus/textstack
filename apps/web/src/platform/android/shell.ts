// The shell's own plugin (apps/android `ShellPlugin.java`): what no Capacitor plugin does. Registered once, here.
import { registerPlugin } from '@capacitor/core'

export const Shell = registerPlugin<{
  setBarsBackground(rgb: { r: number; g: number; b: number }): Promise<void>
  /**
   * `moved`: the Expo app's database was copied now (`counts`: its rows by table; `damaged`: what SQLite said
   * of a database it could not check, moved as it is); `fromExpo`: now or at an earlier launch.
   */
  moveExpoDatabase(): Promise<{ moved: boolean; fromExpo: boolean; counts?: Record<string, number>; damaged?: string }>
  /** The values of `keys` in the Expo app's AsyncStorage; a key it does not hold is not in the answer. */
  expoStoredKeys(options: { keys: string[] }): Promise<{ values: Record<string, string> }>
}>('Shell')

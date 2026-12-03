import { currentBundle } from './liveUpdate'

/**
 * The installed app's version and build number (`App.getInfo()`), when its web bundle was built (#1756), and the
 * live update bundle that runs (#1762; null: the APK's own bundle).
 */
export async function appBuild(): Promise<{ version: string; build: string; builtAt: string; bundle: string | null }> {
  const { App } = await import('@capacitor/app')
  const [{ version, build }, bundle] = await Promise.all([App.getInfo(), currentBundle().catch(() => null)])
  return { version, build, builtAt: __BUILD_TIME__, bundle }
}

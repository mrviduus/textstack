/** The installed app's version and build number (`App.getInfo()`), and when its web bundle was built (#1756). */
export async function appBuild(): Promise<{ version: string; build: string; builtAt: string }> {
  const { App } = await import('@capacitor/app')
  const { version, build } = await App.getInfo()
  return { version, build, builtAt: __BUILD_TIME__ }
}

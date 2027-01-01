import { Shell } from './shell'

/**
 * `navigator.share` of the web, which Android's WebView does not have: the system's list of apps (`ShellPlugin.share`).
 * So the screens share in one way on the web and here. It resolves when the list opens: Android does not say what the
 * reader chooses. Text and links only, no files.
 */
export function startShare(): void {
  if (typeof navigator.share === 'function') return
  navigator.share = ({ title, text, url } = {}) => Shell.share({ title, text: [text, url].filter(Boolean).join('\n') })
}

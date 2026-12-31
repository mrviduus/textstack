import { getApiConfig } from '@textstack/shared'
import { platform } from '../platform'

/** The full address of a page on the website. The Android app does not run on the website's address: the API does. */
export const siteUrl = (path: string) =>
  (platform.appShell ? new URL(getApiConfig().baseUrl).origin : window.location.origin) + path

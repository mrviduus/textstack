import { authFetch, jsonBody } from './client'

/**
 * Feedback (#1790): the server makes a GitHub issue in a private repository from the text. Account only: a guest gets 403.
 * `app` names where it comes from, for example "android 1.2.0 (121)" or "web".
 */
export function send(text: string, app: string): Promise<{ number: number; url: string }> {
  return authFetch('/me/v2/feedback', jsonBody('POST', { text, app }))
}

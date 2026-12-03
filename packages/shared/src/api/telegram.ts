import { authFetch, authFetchResponse } from './client'

/**
 * Telegram for an account (#1754). The bot link carries a one-time code (10 minutes); the reader presses Start in
 * the bot, and the account gets the chat. `available` is false when the server has no bot.
 */
export interface TelegramStatus {
  available: boolean
  linked: boolean
}

export function getStatus(): Promise<TelegramStatus> {
  return authFetch<TelegramStatus>('/me/telegram')
}

/** A new bot link: `https://t.me/<bot>?start=<code>`. */
export async function createLink(): Promise<string> {
  return (await authFetch<{ url: string }>('/me/telegram/link', { method: 'POST' })).url
}

export async function unlink(): Promise<void> {
  await authFetchResponse('/me/telegram', { method: 'DELETE' })
}

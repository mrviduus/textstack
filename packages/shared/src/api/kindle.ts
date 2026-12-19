import { authFetch, authFetchResponse, jsonBody } from './client'

/**
 * Send to Kindle (#2018). The account keeps one Kindle address; a send mails the book's current file there.
 * Account only: a guest gets 403. An error answers `{ error: code }`.
 */
export async function getAddress(): Promise<string | null> {
  return (await authFetch<{ address: string | null }>('/me/kindle')).address
}

/** The server trims and lower-cases it. 400 `kindle_address_invalid` when it is not a Kindle address. */
export async function setAddress(address: string): Promise<string> {
  return (await authFetch<{ address: string }>('/me/kindle', jsonBody('PUT', { address }))).address
}

/** 204 on success. The codes: `kindle_address_missing`, `no_content`, `format_not_accepted`, `file_too_large`, `send_failed`. */
export async function send(bookId: string): Promise<void> {
  await authFetchResponse(`/me/v2/books/${encodeURIComponent(bookId)}/send-to-kindle`, { method: 'POST' })
}

/** The formats a Kindle takes by e-mail. */
export const KINDLE_FORMATS = ['epub', 'pdf']

import { authFetch, buildQuery, getApiConfig, publicFetch } from './client'

/** Book links (ADR-042): the owner sends one, and anyone who opens it can read and download the book. */
export interface LinkedBook {
  title: string
  author: string | null
  description: string | null
  /** The name of the download, with the extension of its format. */
  fileName: string
  byteSize: number
  hasCover: boolean
  /** Who sent the link; null when the account has no name. */
  senderName: string | null
  senderAvatarUrl: string | null
}

/** The path of the link on the website. `v` changes with the book, so a chat reads its preview again. Account only. 404: a friend's book, or the server has no file. */
export async function getBookLink(bookId: string): Promise<string> {
  const { key, version } = await authFetch<{ key: string; version: string }>(`/me/v2/books/${encodeURIComponent(bookId)}/link`)
  return `/b${buildQuery({ k: key, v: version })}`
}

/** No sign-in is needed. 404: the link is wrong, or its book is gone. */
export const getLinkedBook = (key: string) => publicFetch<LinkedBook>(`/shared-book${buildQuery({ k: key })}`)

export const linkedCoverUrl = (key: string) => `${getApiConfig().baseUrl}/shared-book/cover${buildQuery({ k: key })}`

export const linkedFileUrl = (key: string) => `${getApiConfig().baseUrl}/shared-book/file${buildQuery({ k: key })}`

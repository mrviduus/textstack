import { authFetch, authFetchResponse, buildQuery, jsonBody, publicFetch } from './client'

/**
 * Readers of a book and friend requests (#1758). Account only: the API refuses a guest with 403. A reader is on a
 * book card only after they turn on "Show me on book cards" (`discoverable`, off by default).
 */

export interface Friend {
  userId: string
  name: string
  avatarUrl: string | null
}

export interface IncomingFriendRequest {
  id: string
  fromUserId: string
  fromName: string
  fromAvatarUrl: string | null
  bookTitle: string | null
  createdAt: string
}

export interface FriendsState {
  discoverable: boolean
  friends: Friend[]
  incoming: IncomingFriendRequest[]
  outgoing: { id: string; toUserId: string }[]
  /** The readers this reader blocked (ADR-036 section 8). Absent: an older API. */
  blocked?: Friend[]
  /** The messages of TextStack (story 19). Null: none for this account. Absent: an older API. */
  messages?: { readThrough: number; founder: Friend & { hasProfile: boolean } } | null
}

/**
 * The id of the newest message. The texts are in the app; an id only rises. 1: the founder's welcome, the only one today.
 */
export const LAST_MESSAGE = 1

/** How many messages the reader has not opened. */
export const unreadMessages = (s: Pick<FriendsState, 'messages'>): number =>
  s.messages ? Math.max(0, LAST_MESSAGE - s.messages.readThrough) : 0

/**
 * A reader who has the book: `isFriend` already, or `requested` (this reader sent a request that waits). `fraction`
 * is the friend's progress (0 to 1) in a book the two share; null for any other book, and for a reader who is not a friend. `canAsk`: a
 * friend who owns the book and whose copy the caller does not read yet, so the card offers "Ask to read" (#1801).
 */
export interface BookReader extends Friend {
  isFriend: boolean
  requested: boolean
  fraction: number | null
  canAsk?: boolean
  /** The title of their matching book (#1875): the match is soft, so it can differ from the card's. */
  bookTitle?: string | null
}

/** How many readers have a work (never the caller), and how many of them are the caller's friends. */
export interface ReaderCount {
  workKey: string
  readers: number
  friends: number
}

/** The API sends null for an account with no name; the screens show this in its place. */
export const NO_NAME = 'A reader'

export async function getFriends(): Promise<FriendsState> {
  const state = await authFetch<FriendsState>('/me/v2/friends')
  return {
    ...state,
    friends: state.friends.map((f) => ({ ...f, name: f.name ?? NO_NAME })),
    incoming: state.incoming.map((r) => ({ ...r, fromName: r.fromName ?? NO_NAME })),
    blocked: state.blocked?.map((b) => ({ ...b, name: b.name ?? NO_NAME })),
    messages: state.messages && { ...state.messages, founder: { ...state.messages.founder, name: state.messages.founder.name ?? NO_NAME } },
  }
}

/** The reader opened the message with this id: the badge goes on every device. */
export async function markMessagesRead(through: number): Promise<void> {
  await authFetchResponse('/me/v2/messages/read', jsonBody('PUT', { through }))
}

export async function setDiscoverable(discoverable: boolean): Promise<void> {
  await authFetchResponse('/me/v2/friends/discoverable', jsonBody('PUT', { discoverable }))
}

/** Removes a friend, for both readers, and ends the books each lets the other read. Idempotent. */
export async function removeFriend(userId: string): Promise<void> {
  await authFetchResponse(`/me/v2/friends/${encodeURIComponent(userId)}`, { method: 'DELETE' })
}

/**
 * Blocks a reader: ends the friendship and the shared books as `removeFriend` does, and the two do not find each other
 * any more. Idempotent.
 */
export async function blockReader(userId: string): Promise<void> {
  await authFetchResponse(`/me/v2/friends/${encodeURIComponent(userId)}/block`, { method: 'PUT' })
}

/** Ends the block. The two are not friends again. Idempotent. */
export async function unblockReader(userId: string): Promise<void> {
  await authFetchResponse(`/me/v2/friends/${encodeURIComponent(userId)}/block`, { method: 'DELETE' })
}

export type ReportReason = 'harassment' | 'impersonation' | 'content' | 'other'
/** The server takes this many characters. */
export const MAX_REPORT_TEXT = 2000

/** Tells TextStack about a reader. 503: the report did not go, so the reader sends it again. */
export async function reportReader(userId: string, reason: ReportReason, text: string): Promise<void> {
  await authFetchResponse('/me/v2/reports', jsonBody('POST', { userId, reason, text }))
}

/** The discoverable readers who have a book with this title (and this author, when both have one). */
/** The readers of a title. `workKey` null: a readers' book that Open Library does not have (#1876). */
export async function listReaders(workKey: string | null, title: string, author: string | null): Promise<BookReader[]> {
  const query = buildQuery({ title, author })
  const path = workKey ? `/me/v2/catalog/works/${encodeURIComponent(workKey)}/readers` : '/me/v2/catalog/readers'
  const { items } = await authFetch<{ items: BookReader[] }>(`${path}${query}`)
  return items.map((r) => ({ ...r, name: r.name ?? NO_NAME }))
}

/** The reader counts of a search result list, in the same order. At most 50 works in one call. */
export async function countReaders(works: { workKey: string; title: string; author: string | null }[]): Promise<ReaderCount[]> {
  const body = works.map(({ workKey, title, author }) => ({ workKey, title, author }))
  return (await authFetch<{ items: ReaderCount[] }>('/me/v2/catalog/readers/counts', jsonBody('POST', { works: body }))).items
}

/**
 * The id is the caller's, so a retry is the same request. The answer's status: "pending" (sent), "accepted" (the
 * other reader had already asked: now friends), or "cancelled" (they declined lately: nothing is sent).
 */
export async function sendRequest(
  toUserId: string, workKey: string | null, bookTitle: string | null, id: string = crypto.randomUUID(), ask = false, inviteCode?: string,
): Promise<'pending' | 'accepted' | 'cancelled'> {
  // `ask`: "Ask to read" a friend's book (#1801), the only request between friends.
  const answer = await authFetch<{ status: 'pending' | 'accepted' | 'cancelled' }>(
    `/me/v2/friend-requests/${id}`, jsonBody('PUT', { toUserId, workKey, bookTitle, ask, inviteCode }))
  return answer.status
}

/** The code of the reader's invite link (ADR-036), made on the first call. */
export async function getInviteCode(): Promise<string> {
  return (await authFetch<{ code: string }>('/me/v2/friends/invite', { method: 'PUT' })).code
}

/** The link stops for everybody who has it. The next `getInviteCode` makes a new one. Idempotent. */
export async function turnOffInvite(): Promise<void> {
  await authFetchResponse('/me/v2/friends/invite', { method: 'DELETE' })
}

/** Whose invite link it is; no sign-in is needed. 404: the link is off. 400: not a code. */
export async function getInviter(code: string): Promise<Friend> {
  const from = await publicFetch<Friend>(`/invite${buildQuery({ code })}`)
  return { ...from, name: from.name || NO_NAME }
}

/** What an accept of a request for a book did with the book (#1798); null for any other decision. */
export type ShareOutcome = 'shared' | 'limit' | 'no_content' | null

/** Only the receiver decides: "friends" accepts, "cancel" declines. */
export async function decide(id: string, decision: 'friends' | 'cancel'): Promise<ShareOutcome> {
  const answer = await authFetch<{ share?: ShareOutcome }>(`/me/v2/friend-requests/${id}/decide`, jsonBody('POST', { decision }))
  return answer.share ?? null
}

/**
 * The Android app's push token (FCM) on its own sign-in (#1796): the refresh token names the sign-in. A 404 (a refresh
 * rotated the sign-in meanwhile) or a 403 (a guest) is thrown like any other failure.
 */
export async function setPushToken(token: string, refreshToken: string): Promise<void> {
  await authFetchResponse('/me/v2/push-token', jsonBody('PUT', { token, refreshToken }))
}

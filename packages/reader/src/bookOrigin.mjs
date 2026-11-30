// A fixed origin that serves books by name (#1228, ADR-029 Decision 4). The Expo host used it with a native
// interceptor; that host is deleted (#1645). Now only the reader checks (formats, pdfgate, sandbox) load the page
// under BOOK_ORIGIN and serve exactly the files BOOK_PATH matches (bookOriginRoute.mjs). The CSP (carrier.mjs) and
// bookOrigin.test.ts read it too.

export const BOOK_ORIGIN = 'https://appassets.androidplatform.net'
/** The page's base URL in the checks: it gives the page this origin. */
export const PAGE_URL = `${BOOK_ORIGIN}/`

/**
 * The only request paths served, as sent (still percent-encoded): a retained book `books/<sha256>.epub` or a staged
 * one `staging/<ms>.epub` / `staging/dl-<ms>.epub` (the checks' fixtures name them). One fixed shape per directory, so
 * no `..`, `%2F`, `%2e`, `/` or any other byte can reach a file outside them.
 */
export const BOOK_PATH = '^/v2/(books/[0-9a-f]{64}|staging/(dl-)?[0-9]{1,16})\\.epub$'
const bookPath = new RegExp(BOOK_PATH)

/** The CSP `connect-src` sources: the two directories, nothing above them. */
export const BOOK_CONNECT_SRC = `${BOOK_ORIGIN}/v2/books/ ${BOOK_ORIGIN}/v2/staging/`

/** The page's URL for a host file name (`books/…` or `staging/…`, relative to `files/v2/`); null for any other. */
export function bookUrl(file) {
  const path = `/v2/${file}`
  return bookPath.test(path) ? BOOK_ORIGIN + path : null
}

/**
 * What the interceptor serves for a request URL: the file name under `files/v2/`, or null (it answers 404 and never
 * lets the request reach the network). Only https on BOOK_ORIGIN, no query, no fragment, the encoded path as sent.
 */
export function servedFile(url) {
  const u = String(url)
  if (!u.startsWith(PAGE_URL)) return null
  const path = u.slice(BOOK_ORIGIN.length)
  return bookPath.test(path) ? path.slice('/v2/'.length) : null
}

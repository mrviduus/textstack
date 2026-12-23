// Where the web app serves the V2 reader (frame.mjs, #1219, #1225). Its own module, so the web host, the e2e
// spec, the dev server's path check and the build assertion do not load the whole page to know it.
/** Everything the reader serves lives under this prefix: the frame shell, its content-hashed page script and the parts. */
export const READER_DIR = '/reader/'
export const READER_FRAME_PATH = '/reader/frame.html'
/** The path of the page script and of each part: `page.<first 16 hex of its SHA-384>.js`, cached as immutable. */
export const READER_SCRIPT_PATH = /^\/reader\/page\.[0-9a-f]{16}\.js$/

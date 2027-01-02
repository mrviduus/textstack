/**
 * The platform seam (ADR-035): the only code that knows if the app runs on the web or in the Android shell.
 * Screens and hooks use `platform` and never ask which platform it is.
 *
 * The build picks the implementation: `VITE_TARGET=web` (the default) uses `web.ts`, `VITE_TARGET=android`
 * uses `android.ts`. `vite.config.ts` resolves `@platform-target` to one of the two files, so the other file
 * is not in the bundle.
 *
 * The reader route's members are in `reader.ts`, a second module: only the reader's lazy chunk loads them.
 */
import type { highlightCoverUrl, highlightsApi } from '@textstack/shared'
import type * as auth from '../api/auth'
import type * as userBooks from '../api/userBooks'
import type { MergeMap } from '../lib/mergeMap'
import type * as vocabulary from '../api/vocabulary'

/** The daily vocabulary reminder's choice: on or off, and the time of day (24 h clock). */
/** Android: what the sync status shows (#1861, #1872). `last`: when a full pass last ended with everything sent and
 * pulled, or null. `pending`: the changes that wait on this device. `refused`: this device's library is another
 * account's. `running`: a pass runs now. `failed`: the last pass ended with an error. `off`: the server has the sync off. */
export interface SyncStatus { last: number | null; pending: number; refused: boolean; running: boolean; /** The last pass stopped early; the app tries again in some seconds (#2077). */ retrying: boolean; failed: boolean; off: boolean }

/** Android: a newer version of the app in Play. `version`: its version code. `ready`: downloaded, a restart installs it. */
export interface AppUpdate { state: 'none' | 'available' | 'downloading' | 'ready' | 'failed'; version: number }

export interface VocabReminderSettings { enabled: boolean; hour: number; minute: number }
export interface VocabReminder {
  /** The stored choice (off until the reader turns it on). */
  get(): VocabReminderSettings
  /**
   * Stores the choice and schedules (or cancels) the notification; `text` is what the notification says.
   * False: the reader did not allow notifications; the stored choice is then off.
   */
  set(next: VocabReminderSettings, text: { title: string; body: string }): Promise<boolean>
}

/**
 * An implementation also sets up the shared API client (`initApi`) on load. The rest of the app
 * imports `api/client.ts`, which imports this file, so the client is set up before first use.
 *
 * An implementation imports app modules, and some of them import this file back. So never read
 * `platform` at module load outside this folder: read it inside a function.
 */
export interface Platform {
  /** How calls to the API identify the reader. Web: the session cookie. Android: a bearer token. */
  transport: {
    /** What a direct `fetch` to the API adds to its `RequestInit`. Synchronous: a write in `pagehide` uses it. */
    fetchInit(): { credentials?: RequestCredentials; headers?: Record<string, string> }
  }
  /**
   * The account calls: sign-in, sign-out, the guest session, the profile. Web: `api/auth.ts`, the session cookie.
   * Android: the same routes in bearer mode, the tokens in secure storage. The signatures are the ones in `api/auth.ts`.
   */
  account: Pick<typeof auth,
    | 'getCurrentUser' | 'refreshToken' | 'loginWithEmail' | 'registerWithEmail' | 'loginWithGoogle' | 'logout'
    | 'createGuestSession' | 'forgotPassword' | 'resetPassword' | 'updateProfile' | 'uploadAvatar' | 'deleteAvatar'
    | 'deleteAccount' | 'approveDevice' | 'denyDevice'>
  /** What the account's data does as the session changes (`AuthContext` tells it). */
  session: {
    /** A user is set (a sign-in, a restored session, a new guest). Web: starts the server probe. */
    userSet(): void
    /** The start-up session check ended, with or without a user. */
    settled(): void
    /** The account changed (sign-out, another account): drop the previous account's data in memory. */
    accountChanged(): void
    /** After a sign-in: re-key the local queues by the merge map. */
    signedIn(merge: MergeMap | undefined): Promise<void>
    /** A real (not guest) session was restored at start. Android: starts a sync. Web: nothing. */
    restored(): Promise<void>
  }
  /**
   * What must end before the first render; it never rejects. Android: the install move (#1643), so the first
   * render reads the settings of the app this one replaced. The website has none.
   */
  ready?(): Promise<void>
  /**
   * After the first route screen commits (`AppStarted` in Layout and the reader route), never after the error fallback; it never throws. Android: the bundle started, so no rollback, and a look for a newer
   * bundle (the live updates, #1762). The website has none.
   */
  appStarted?(): void
  /**
   * True on the website: it shows its own parts, the cookie banner, the banner for the Android app and the
   * footer's links to the Play store. False in the Android app. The footer itself stays: it has the legal
   * and account links. The analytics script in `index.html` is not covered: the shell build drops it (#1643).
   */
  siteChrome: boolean
  /**
   * True in the Android app: it opens on the library (no landing page), has no site footer and always shows
   * the tab bar. False on the website, where a phone-width screen gets the same layout from CSS alone.
   */
  appShell: boolean
  /**
   * The `src` for an image the API serves to its owner (a book's cover). Web: the URL itself, the cookie goes
   * with it. Android: an `<img>` sends no bearer, so the image is fetched with it and the answer is a blob: URL
   * (undefined when the fetch fails). Runs in render: never throws; the same URL gives the same answer.
   */
  imageSrc(url: string): string | Promise<string | undefined>
  /**
   * The system Back key (Android). What is open on top of the page (a sheet) registers a handler while it is
   * open; Back runs the newest one, and the returned function takes it off. Web: there is no such key, a no-op.
   */
  onBackButton(handler: () => void): () => void
  /** The screen stays on (a book is open) until the returned function is called. Never throws. */
  keepAwake(): () => void
  /**
   * Android, the reader: the page is drawn under the status and navigation bars (`true`) or inside them again.
   * Resolves with `under` as it is now (false before Android 15: the page stays inside the bars) and the bars'
   * sizes in CSS pixels. Absent on the website: a browser's page has no such bars.
   */
  underBars?(under: boolean): Promise<{ under: boolean; top: number; right: number; bottom: number; left: number }>
  /**
   * Android, the reader: `false` while the reader is on the screen. Then a selection of book text gets no system
   * text menu (Copy, Select all, …) over the reader's own selection bar (#1854). Never throws.
   */
  systemTextMenu?(on: boolean): void
  /**
   * Android, the reader: a swipe that starts in this area at the right edge (CSS pixels) goes to the page, not to the
   * system's Back: the handle of the side menu is there. Null: no area. Absent on the website. Never throws.
   */
  edgeHandle?(area: { top: number; width: number; height: number } | null): void
  /**
   * Android: `handler` runs when the app goes to the background, before the push of the changes. This WebView never
   * sends `visibilitychange`, so the reader saves its last page here. Returns the unsubscribe. Absent on the website:
   * `visibilitychange` and `pagehide` work there.
   */
  onAppHidden?(handler: () => void): () => void
  /**
   * Android: the sync status (#1861, #1872). The app syncs by itself; `run` starts a pass at once and retries the
   * failed changes. Each pass sends 'sync-status' when it starts and ends, and 'sync' when it ends. Absent on the website: it
   * writes to the server at once.
   */
  sync?: { status(): Promise<SyncStatus>; run(): Promise<void> }
  /** Android: the status bar hides while a book is read with the reader's bars hidden. Never throws. */
  statusBarHidden?(hidden: boolean): void
  /** A short vibration as feedback for an action. Android only; a no-op on the website. Never throws. */
  haptic(kind: 'light' | 'success' | 'error'): void
  /**
   * Pushes for a new friend request (#1796). `ask`: the first friend action asks for the permission, when the
   * reader has not answered yet. Absent on the website. Never throws.
   */
  push?: { ask(): void }
  /** The daily vocabulary reminder, a notification of the Android app. Absent on the website. */
  vocabReminder?: VocabReminder
  /**
   * Android: the installed version and build number, when the app's web bundle was built (an ISO time), and the
   * id of the live update bundle that runs (null: the APK's own bundle). The Profile tab shows them. Absent on the website.
   */
  appBuild?(): Promise<{ version: string; build: string; builtAt: string; bundle: string | null }>
  /**
   * Android: the update of the app itself, from Play (a live update needs none of this). `watch` tells the state now, at
   * each change, and when the app shows again; the returned function stops it. `start`: Play asks the reader and
   * downloads. `restart`: installs what is ready. Absent on the website.
   */
  appUpdate?: { watch(handler: (update: AppUpdate) => void): () => void; start(): Promise<void>; restart(): Promise<void> }
  /** Google sign-in. Web: Google Identity Services. Android: the native account chooser. */
  google: {
    /** Sets up the sign-in once. `onIdToken` gets the Google id token of each sign-in. False: not offered. */
    init(onIdToken: (idToken: string) => void): Promise<boolean>
    /** Draws the Google button into `el`. */
    renderButton(el: HTMLElement): void
    /** After sign-out: the next sign-in does not pick the account by itself. */
    signOut(): void
  }
  /**
   * The reader's books: the library, the book page, upload, finish and delete. Web: the server
   * (`api/userBooks.ts`). Android: the library on the device. The signatures are the ones in `api/userBooks.ts`.
   */
  library: Pick<typeof userBooks,
    | 'getUserBooks' | 'getUserBook' | 'getUserTags'
    | 'uploadUserBook' | 'deleteUserBook' | 'markUserBookComplete' | 'unmarkUserBookComplete'
    | 'bulkFinishUserBooks' | 'bulkDeleteUserBooks' | 'getUserBookCoverUrl' | 'getUserBookFileUrl' | 'setUserBookDescription'> & {
    /**
     * True on Android: the library is on the device, so the list and a book's page answer with no session
     * (the books stay readable after a sign-out). False on the web: the server needs a session.
     */
    withoutSession: boolean
  }
  /**
   * The saved words: the reader's word popup, the vocabulary page and the review. Web: the server
   * (`api/vocabulary.ts`). Android: the store on the device. The signatures are the ones in `api/vocabulary.ts`.
   */
  vocabulary: Pick<typeof vocabulary,
    | 'saveWord' | 'getWords' | 'getBookWords' | 'deleteWord' | 'deleteAllWords' | 'updateWord' | 'restoreWord'
    | 'getReaderVocab' | 'getReviewQueue' | 'submitReview'>
  /** The highlights page: every highlight of every book. Web: the server. Android: the store on the device. */
  highlights: Pick<typeof highlightsApi, 'getAllHighlights'> & {
    /** The cover of a highlight's book. */
    coverUrl: typeof highlightCoverUrl
  }
}

export { platform } from '@platform-target'

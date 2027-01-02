---
name: motion
description: How TextStack moves — when to animate and when not to, the motion tokens, and recipes for highlights, the word card, saved words, loading, success ticks, icon swaps, sheets and the end of a book. Use when you add or review an animation, a transition, a loading state or press feedback in apps/web or packages/reader, or when someone asks to make the app feel more alive.
---

# Motion

TextStack is a reading app. Motion answers the reader's action, then it stops. The text of the book never moves by itself.

## How to use this skill

1. Read the component and its CSS. Do not start from a recipe.
2. Ask the four questions in "Decide first". If one answer is no, do not animate.
3. For an audit, show a table first: place, problem, change, priority. Wait for the owner's choice.
4. Change one interaction in one PR. Use the tokens.
5. Do the checks in "Before you finish".

## Decide first

1. **Does it explain something?** Good reasons: "your tap worked", "this came from there", "this is done", "wait".
2. **Is it rare enough?** See the table.
3. **Is the action done at once?** The save, the page turn and the navigation never wait for an animation.
4. **Can the reader interrupt it?** A second tap in the middle must work.

| How often | Examples | Motion |
|---|---|---|
| All the time | page turn, scroll, keyboard shortcut, typing, command palette | none |
| Often in one session | tap on a word, show the bars | 80–150 ms, small |
| A control of the app | switch, tab, option, main button | 380–460 ms, inside the control; the result comes at once |
| Sometimes | new highlight, saved word, sheet, menu | 150–220 ms |
| Rare | first upload done, book finished, review finished | up to 400 ms, one time |
| The theme | the theme button, the theme chips | 900 ms, one time |
| A real wait | the start of the Android app, a slow book | the loading scene, until the content is ready |

## Tokens

The tokens are in `:root` of `apps/web/src/styles/theme.css`. Some old CSS still has its own values (0.15s, 0.3s). Move them to tokens only in the files that the PR touches.

```css
--motion-instant: 80ms;   /* press, hover colour */
--motion-fast: 140ms;     /* icon swap, word card */
--motion-base: 200ms;     /* highlight, menu, toast */
--motion-slow: 240ms;     /* sheet, bars */
--ease-enter: cubic-bezier(0.2, 0.9, 0.3, 1);   /* appears, answers a tap */
--ease-move: cubic-bezier(0.6, 0, 0.3, 1);      /* moves from place to place */
```

- An exit takes about 75% of the time of its entrance.
- `--motion-stretch` (460 ms) is for controls that stretch: switches, the mark of a group.
- Use `linear` only for spinners and progress. `linear(…)` with points is a spring, and it is allowed.
- Do not use `ease-in`: it starts slowly, so the app feels late.

The page of the reading engine is a separate document in an iframe. It does not see these variables. Write the same numbers there and name this skill in a comment.

## Hard rules

- **No new library.** CSS and the Web Animations API are enough. Ask the owner before you add a dependency.
- **Animate `transform` (also `translate`, `scale`, `rotate`), `opacity`, `clip-path` and SVG `stroke-dashoffset`.** Use `filter: blur()` only on an icon. Never animate `width`, `height`, `top`, `left` or `margin`.
- **State changes use `transition`.** A transition can turn back in the middle; `@keyframes` cannot. Use `@keyframes` for one entrance. A shape with several steps uses the Web Animations API, and a second tap starts from the shape that is on the screen.
- **Reduced motion always works.** `reader.css` already stops all motion inside `.v2-reader`: it sets a duration of 0.01 ms, not `none`, so code that waits for the end still runs. Other screens and the iframe page need their own `prefers-reduced-motion` rule.
- **Never show success before the save is real.** The tick, the filled icon and "Saved" come after the device or the server kept the data. While it waits, show the busy state. When it fails, show the error in the same place.
- **No brand motion on the reading screen.** Stars, orbits and the turning mark belong to the landing page and the header. The one exception is the loading scene, before the book shows.
- **The reader never loses the place.** No animation moves the text or changes the page.
- **Motion is never the only signal.** Keep the text, `role="status"` and `aria-live`.
- **Nothing loops** on a screen where a person reads. The exceptions are a spinner or the loading scene during a real wait, and the wave during a real upload.
- **Test on the Android app.** It runs the same code in a WebView on slower devices.

## Recipes: the reading screen

**New highlight: the colour paints across the text.**
Where: `paintFresh()` in `packages/reader/src/page.mjs`, the numbers in `paint.mjs`.
- Only the highlight that the reader made now paints. `decorate()` runs again on each font change, on each resize and when a section loads, so a one-time `fresh` flag marks it. A restored or synced highlight appears with no motion.
- Each line grows from its start edge in 200 ms. It starts 40 ms after the line before it. The total is 360 ms or less.
- Right-to-left text starts from the right. Vertical text starts from the top.
- After a change in `packages/reader/src`, run `pnpm -C packages/reader build`. Commit `readerPage.generated.ts` with it.

**Word card: it grows out of the word, and goes back into it.**
Where: `reader/popups/cardMotion.ts`, called by `ReaderCard.tsx`. Every card: a word, a selection, a highlight, a friend's highlight. Videos: `docs/internal/design/reading-screen-phone/`.
- It opens and closes the same way: `scale(0.1 → 1)` with a fade, 240 ms, from the middle of the word. Closing plays it in reverse. The reader sees where the card came from and where it went.
- Every close does this: ×, a tap in the book, Back, Escape, the timer, a save. The one exception: the word left its place (a page turn, a scroll). Then the card only fades, 140 ms.
- The card closes at once. What the reader sees is a copy that takes no taps, so the book never waits.
- Another word replaces the card at once: no old card leaves while a new one opens.
- Closed while it opens, it goes back from the shape that is on the screen.
- When the translation arrives, only its text fades in. Do not animate the card's height.
- Save is a small pale green pill at the end of the tools row. The word is the main thing in the card, not the button. The pill is 30 px high, its touch area 48 px. The tools never wrap. The rows stay at the bottom edge while a long explanation scrolls above them.

**Saved word: the save, then the underline.**
Where: `SaveButton` and the timers in `ReaderCard.tsx`, `holdsMarks` in `ReaderPopups.tsx`, `.save-icon` in `styles/reader.css`. The order:

| Step | Time |
|---|---|
| The pill closes into a circle (`clip-path`), and a ring turns in it while the word saves | 600 ms or more, so it never flashes |
| The ring closes | 200 ms |
| The circle fills with the brand colour and gives one small pop. The tick draws in it | 420 ms |
| The card stays | 1 s |
| The card goes back into the word | 240 ms |
| The line under the word draws from its start edge | 200 ms |

- The tick comes only after the save succeeded. If the save fails, the pill comes back, the card shows the error and stays open.
- Nothing waits for the motion. A tap in the book or a page turn closes the card at any moment. The card takes no taps while it leaves.
- Remove shows with the tick: the reader may change their mind. A tap on the card keeps it open.
- A word that was saved before shows its tick with no motion.
- Only the word that the reader chose draws its line. Its other occurrences appear.
- Do not send the word itself across the screen. A small dot jumps to the progress bar (see the next recipe).

**A new mark jumps to its place on the progress bar.** "It is kept, and this is where it lives."
Where: `reader/hooks/useMarkDots.ts`, `reader/MarkDots.tsx`, `.mark-dot`, `.mark-jump` and `.mark-line` in `styles/reader.css`, `placeMarks` in `packages/reader/src/page.mjs`.

| Step | Time |
|---|---|
| The dot leaves the end of the word or passage and moves in a soft arc | 400 ms |
| It lands with one small pulse | 160 ms |
| With the bars hidden: a thin line at the bottom edge takes the dot, then fades | 1.5 s in all |

- It jumps only after the save succeeded. A word jumps after its card closed.
- The dot takes no taps, and the text does not move. The reader can turn the page at any moment: the dot still lands.
- Only a mark made now jumps. The marks of an opened book, and synced ones, appear.
- No jump when the page of the mark is not on the screen, or with reduced motion. The dot appears in its place.
- Never guess a place. A word whose sentence is not there, or is there two times, has no dot.
- Dots that are too close are one dot. It says how many it holds. The thumb stays the clearest thing on the bar.
- On a phone there are no dots on the bar. The dot flies into the handle of the side menu (see the next recipe).

**The side menu on a phone.** "Everything about this book is here, behind the page."
Where: `reader/ReaderSide.tsx`, `reader/SideIcons.tsx`, `reader/hooks/useUnseen.ts`, `.reader-side` in `styles/reader.css`.

| Step | Time |
|---|---|
| A finger has the handle: the menu is under it, 1:1, with no easing | as long as the finger |
| The finger leaves: the menu goes on at the finger's speed | 170–380 ms |
| A new dot lands: the handle springs one time and stays bright, then it is a trace again | 440 ms, then 1.8 s |
| The menu opens with something new: that icon squats, jumps, squashes and settles. The next one starts 80 ms later | 420 ms |
| The reader taps an icon: a small move of its own. The pill goes to it like a drop | 200 ms, 460 ms |
| The section opens: the new rows are on a pale green background that fades | 1.6 s |

- A flick opens or closes, however short. Else the menu opens after a quarter of the screen. It can be caught on its way.
- It closes the way it came: a push to the right, anywhere. The list still scrolls.
- The hop is one time for each opening, until the reader looked. Nothing loops.
- The section opens at once. It never waits for the move of its icon.
- The logo of an assistant does not move: it is not our drawing.
- Reduced motion: the menu still follows the finger. No flight and no hop, but the dot and the number are there.
- While the reader reads, the handle is only an outline. It looks out one time, in the first book on the device.

**The other buttons of the word card: each one shows its own result.**
Where: `Action` in `ReaderCard.tsx`, `.reader-card__icon--new` and `.reader-card__action--waiting` in `styles/reader.css`.
- Remove: the save in reverse. The circle opens into the pill, 240 ms, and the word "Save" returns.
- Copy: the icon becomes a tick, 140 ms. After 700 ms the card closes. If the reader uses the card again in that time, or the copy fails, the card stays.
- Explain: the lamp breathes only while the answer is on its way. Then the text fades in.
- Listen: the icon changes from the speaker to the spinner to the stop square, 140 ms each.
- A colour or Note: no motion of its own. The highlight that paints in the book is the answer.

**Loading scene: the mark and a light on the edge.** The start of the Android app, and a book that opens slowly.
Where: `loading/scene.ts`, `loading/scene.css`; `loading/boot.ts` (the Android start, inline in index.html); `loading/useOpeningScene.ts` (a book).
- The satellite makes one turn in 1.5 s, bigger in front and smaller behind. It lights the edge of the screen: a 2 px line and a glow 30 px deep.
- Ready: in 0.7 s the light closes into a ring, the mark fades, then the ring fades and the content appears. The mark and the content are never visible together. A scene that showed for less than 0.5 s only fades.
- A book gets the scene only after 0.3 s. The text says "Opening <title>…", with the percent of a download. Never invent progress.
- One scene at a time: a book that opens at the start takes the scene of the start.
- The work never waits for the scene. A tap ends the finish, and the whole turn of the first start. An error ends the scene at once.
- Only `transform` and `opacity`, in the Web Animations API: the scene stays smooth while the main thread loads the app.
- When it ends, the element leaves the page. Reduced motion: a still mark, no light.

**Side panel on a wide screen** (contents, settings).
Where: `reader/ReaderPanel.tsx`; `.reader-drawer-backdrop`, `.reader-toc-drawer`, `.reader-settings-drawer` in `styles/reader.css`.
- A panel opens from the side where its button is: both open from the right. 200 ms, the backdrop fades in 140 ms.
- It leaves at once. An exit needs a closing state that is not worth its code.
- A phone has the side menu in place of it.

**The `⋯` menu** (a wide screen).
Where: `.assistant-menu__list--end` in `styles/books.css`, `AssistantPanel.tsx`.
- Now it appears in one frame. Readers open it often, so keep it short: `scale(0.97 → 1)` with a fade, 120 ms, `transform-origin: top right`. No motion when it closes.

**Bookmark icon.**
Where: the `v2-bookmark` button in `ReaderHost.tsx`, `.reader-bookmark--tapped`.
- On a tap, the icon scales `0.85 → 1` and its fill fades, 140 ms. When a page turn changes the state, there is no motion: the class is there only after a tap.

**Top and bottom bars.** They already slide and fade in 300 ms. Keep the motion and use the tokens.

**End of a book: one quiet moment.**
Where: `reader/FinishBook.tsx`. Keep it calm: a finished book is not a score.
- Use the ring that becomes a tick, then show the text.
- Play it when the book becomes finished now, not each time a finished book opens.
- No confetti, no counters, no streaks.

**Page turn, scroll, search results, contents list:** no added motion.

## Recipes: shared parts

**Ring that becomes a tick** (save, upload, finish). One icon everywhere: 26 to 28 px, stroke 1.75, round caps and joins. The icon has no fill and no bounce. On the word card, the circle behind it fills (see "Saved word").

```html
<svg class="save-icon" width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
  <circle class="save-icon__ring" cx="12" cy="12" r="10" pathLength="1" />
  <path class="save-icon__tick" d="M7.9 12.3l2.8 2.8 5.5-5.5" pathLength="1" />
</svg>
```

- The CSS is `.save-icon` in `styles/reader.css`. Both parts use `stroke-dasharray: 1 2`. A dash offset of 1.1 hides a part with its round cap, 0 shows all of it.
- Keep one element from the first state to the last one. A new element starts again, and the ring jumps.
- The turn pauses when the ring closes, so the ring closes where it is.

**Icon swap** (play/pause, save/saved, copy/copied). Put both icons in one grid cell. The old one goes to `opacity: 0; scale(0.8); blur(2px)`. The new one comes from the same values. 140 ms. Change `aria-label` at once.

**Switch.** All switches are `components/SwitchTrack.tsx`. 460 ms. The colour pours in from the left side of the track. The thumb, width × height:

| Time | Shape | Place |
|---|---|---|
| 0% | 1 × 1 | start |
| 28% | 1.3 × 0.82 | half way |
| 45% | 1.24 × 0.86 | almost at the wall |
| 60% | 0.78 × 1.14 | hits the wall |
| 80% | 1.05 × 0.97 | at the wall |
| 100% | 1 × 1 | at the wall |

**Tabs and option groups.** Put `<Drop />` (a pill) or `<Drop line={n} />` (a line) from `components/Drop.tsx` in the group.
- The mark stretches like a drop: the front edge goes first, the back edge catches up, then a small squash. 460 ms.
- It finds the chosen one by `aria-selected`, `aria-pressed` or `aria-current`. Set its colour with `--drop` in `styles/controls.css`.
- On another row, or from no choice, the mark appears in 140 ms.

**Press.** The rules are in `styles/controls.css`.
- A main button has the class `press-main`. It goes to `0.95 × 0.9`, springs back in 380 ms, and a soft mint wave starts from the point of the tap (`lib/pressWave.ts`).
- Small and icon buttons go to `0.97`, 80 ms, with no wave. The reading screen keeps this press for all its buttons.
- Text links and list rows change colour only.

**Theme.** `lib/themeWave.ts`. The moon turns into the sun. The new theme spreads from the button over the screen: an uneven edge, a green crest of 34 px in front, 900 ms.
- It uses View Transitions. Without them, the theme changes at once.
- A tap during the wave ends it and does its work. A second change of the theme happens at once, with no second wave.
- While a wave runs, `<html>` takes every tap: `passTap()` gives it to what is under the finger.
- The colours on the reading screen change with no wave.

**Upload.** `components/library/UploadWave.tsx`. Water fills the drop area. Its level is the real percent. Never invent progress.
- The crest moves only while the file uploads.
- The percent is text above the water, and a `progressbar` for screen readers.
- When the upload fails, the water goes down and the error shows.

**Plus of the Upload button.** It turns 90° on hover, 240 ms. A finger has no hover.

**Text change** ("Saving…" → "Saved"). Fade the old text out and the new text in, 140 ms. Keep the width of the button, or the row jumps. A morph letter by letter is not worth its code.

**Menu or popover.** It opens from its button: `transform-origin` on the button's side, `scale(0.95 → 1)`, 200 ms or less.

**Sheet and toast.** They already move. Give them the tokens. Do not add a bounce.

**List.** Stagger only a list that appears for the first time: 30 ms for each item, 8 items at most. A sort or a filter changes at once.

**Number.** Do not roll numbers. Reading statistics are quiet facts, not a reward.

**Error.** Move the field 4 px left and right two times, 250 ms, together with the error text. Use it only when the reader sent something wrong, not for a network failure.

**Cover → book.** An optional experiment: the cover in the library grows into the book page. Use `document.startViewTransition` with the same `view-transition-name` on both covers. Check that the function exists; without it, navigate as now. Do not hold the navigation while the book loads.

## The landing page

It already has much motion: the galaxy, the change from shelf to book, and the phone in "Never lose your thread". Do not add a second show. Only small answers are missing: a hover transition and a press on `.home-cta__primary`. Keep the "Pause motion" button working for all of it.

## Not for TextStack

- Glowing screen edges, moving gradients, 3D backgrounds: they compete with the text. The loading scene can light the edge, because no text is on the screen then.
- Buttons that fly out of one button: they hide actions, and they are hard to use with a screen reader.
- Covers that tilt with the pointer, parallax, animation on scroll.

## UX rules that need no motion

- A tap gets an answer in 100 ms. A wait longer than 400 ms shows what happens.
- A target for a finger is at least 48 × 48 px. Make the hit area bigger, not the icon.
- One main button on a screen. It uses the brand fill (`--color-brand`, on the reading screen `--reader-accent`). Green marks the main action, what is selected, progress and focus, not every button. The word card is the exception: its Save is a pale pill, and "Saved" is a small filled circle with a tick.
- Put rare options behind "More".
- The action that the reader wants most is the biggest and the nearest one. On the library that is "Continue".
- A dangerous action is far from the main one, and the reader can undo it or must confirm it.
- The same thing has the same name, the same place and the same look on the web and on the phone.
- Show the result next to the button that made it. Use a toast only when the button is gone.
- The end of a flow says what the reader achieved and gives one next step.

## Before you finish

1. Tap two times fast, and tap in the middle of the motion. Nothing jumps or locks.
2. Turn on reduced motion. The result is the same, with no movement.
3. Change the font size and turn pages after a new highlight. Nothing plays again.
4. Look at it in the light, sepia and dark themes that the screen has.
5. Slow the CPU 4 times in DevTools, or use a real Android phone. The motion stays smooth.
6. Run `pnpm -C apps/web test`. If you changed the engine page, also run `pnpm -C packages/reader test` and `pnpm -C packages/reader check`.
7. In the PR, attach a short screen recording.

## Where the ideas come from

The ideas are common practice: Disney's 12 principles of animation, the "Laws of UX", and [Emil Kowalski's writing on UI animation](https://emilkowal.ski/ui/great-animations). The UX rules follow [Laws of UX](https://lawsofux.com/), [Nielsen's 10 heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/) and the [Web Interface Guidelines](https://interfaces.rauno.me/). The choices and the numbers here are ours.

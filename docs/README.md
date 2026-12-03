# TextStack docs

TextStack is a library you carry with you. You add a book, read it on the web or on Android, save
the words you do not know, and talk about a chapter with your AI assistant.

## You read books

The app is at [textstack.app](https://textstack.app/), and on
[Google Play](https://play.google.com/store/apps/details?id=app.textstack.mobile) for Android.
All help pages: [Help](help/index.md).

<div class="cards">
  <a class="card" href="help/add-a-book.md">
    <img src="assets/help/library-empty.png" alt="">
    <strong>Add a book</strong>
    <span>EPUB, MOBI, AZW3, FB2, CBZ or PDF, from your device.</span>
  </a>
  <a class="card" href="help/read.md">
    <img src="assets/help/reading-screen.png" alt="" style="object-position: 50% 45%">
    <strong>Read</strong>
    <span>Turn pages, change the text size, listen.</span>
  </a>
  <a class="card" href="help/words.md">
    <img src="assets/help/word.png" alt="" style="object-position: 50% 75%">
    <strong>Save words</strong>
    <span>Tap a word, see what it means, practise it later.</span>
  </a>
  <a class="card" href="help/highlights.md">
    <img src="assets/help/highlight.png" alt="" style="object-position: 50% 72%">
    <strong>Highlights and notes</strong>
    <span>Mark a passage in a colour and add a note.</span>
  </a>
  <a class="card" href="help/read-offline.md">
    <img src="assets/help/library.png" alt="">
    <strong>Read with no network</strong>
    <span>On Android, your books stay on the phone.</span>
  </a>
  <a class="card" href="help/find-a-book.md">
    <img src="assets/help/search.png" alt="">
    <strong>Find a book</strong>
    <span>Search Open Library, and keep a book to read next.</span>
  </a>
  <a class="card" href="help/friends.md">
    <img src="assets/help/who-reads.png" alt="">
    <strong>Friends</strong>
    <span>See who reads a book, and let a friend read yours.</span>
  </a>
  <a class="card" href="help/account.md">
    <img src="assets/help/account.png" alt="">
    <strong>Your account</strong>
    <span>Guest or account, and how to close it.</span>
  </a>
</div>

## You run TextStack or change it

Start with [the stories](stories/index.md): thirteen short stories say how people use TextStack, with no
code. The [glossary](glossary.md) gives one word for each thing.

<div class="cards">
  <a class="card card-icon" href="start/run-locally.md">
    <img src="assets/pixel-icons/start-here.svg" alt="">
    <strong>Run it locally</strong>
    <span>Three short lessons, from a copy of the code to a book open on your screen. <em class="lesson-progress" data-lessons="run" data-total="3"></em></span>
  </a>
  <a class="card card-icon" href="start/first-pr.md">
    <img src="assets/pixel-icons/contribute.svg" alt="">
    <strong>Ship a first pull request</strong>
    <span>Three short lessons: pick the work, change and check, open the pull request. <em class="lesson-progress" data-lessons="pr" data-total="3"></em></span>
  </a>
  <a class="card card-icon" href="architecture/story.md">
    <img src="assets/pixel-icons/architecture.svg" alt="">
    <strong>See how it works</strong>
    <span>A book's journey through TextStack, as a short story with pictures.</span>
  </a>
  <a class="card card-icon" href="self-host/index.md">
    <img src="assets/pixel-icons/self-host.svg" alt="">
    <strong>Self-host</strong>
    <span>What works on your own server today, and what is missing.</span>
  </a>
</div>

## Look something up

- [Settings](reference/environment-variables.md): every environment variable.
- [Connect an AI assistant](reference/mcp.md).
- [Tests](guides/testing.md): the layers, and how to run a scenario and see each step in the app.
- [The data](architecture/data-model.md) and [the rules for reading and writing it](architecture/data-access.md).
- [Decisions](architecture/adr/): why each big choice was made. Read the status line of a decision first.

## Where the project is now

TextStack runs on **V2**: one library and one reading screen, live since 2026-11-17.

- [The move to V2](internal/v2/v2-overview.md), kept as history.
- [What changed, week by week](https://textstack.app/en/changelog).
- [Status](STATUS.md): what is being worked on and what is known to be broken.

## Rules for these docs

- A change to a command, a setting, a route or a setup step edits the page that states it, in the
  same pull request.
- One home for each fact.
- Simple technical English: [how we write](writing.md). The [glossary](glossary.md) has the word for each thing.
- Links are checked by CI: `node tools/checks/check-doc-links.mjs`.

The maintainer's working notes (runbooks, postmortems, the V2 plan) live in [`internal/`](internal/) and are not
published on the docs site.

# TextStack docs

TextStack is a library you carry with you. You add a book, read it on the web or on Android, save
the words you do not know, and talk about a chapter with your AI assistant.

## You read books

The app is at [textstack.app](https://textstack.app/), and on
[Google Play](https://play.google.com/store/apps/details?id=app.textstack.mobile) for Android.

[Help](help/index.md): add a book, read with no network, save words, talk with your assistant.

## You run TextStack or change it

The rest of these pages are for you.

### Start with the stories

Eight short stories say how people use TextStack. No code, no technical names. Read them first: the
words in them are the words of the whole project.

- [The stories of TextStack](stories/index.md)
- [The words of TextStack](glossary.md): one word for one thing, and the list of areas.

### What do you want to do?

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="start/run-locally.md"><img src="assets/pixel-icons/start-here.svg" width="48" height="48" alt=""></a>
      <h3><a href="start/run-locally.md">Run it locally</a></h3>
      Three short lessons, from a copy of the code to a book open on your screen.
    </td>
    <td width="50%" valign="top">
      <a href="start/first-pr.md"><img src="assets/pixel-icons/contribute.svg" width="48" height="48" alt=""></a>
      <h3><a href="start/first-pr.md">Ship a first PR</a></h3>
      Three short lessons: pick the work, change and check, open the pull request.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="self-host/index.md"><img src="assets/pixel-icons/self-host.svg" width="48" height="48" alt=""></a>
      <h3><a href="self-host/index.md">Self-host</a></h3>
      It runs locally today. Production self-hosting is not packaged yet: what works, what is missing.
    </td>
    <td width="50%" valign="top">
      <a href="architecture/index.md"><img src="assets/pixel-icons/architecture.svg" width="48" height="48" alt=""></a>
      <h3><a href="architecture/index.md">See how it works</a></h3>
      The parts of TextStack and how a book moves between them.
    </td>
  </tr>
</table>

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

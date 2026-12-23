<p align="center">
  <img src="docs/assets/readme-banner.png" alt="TextStack. Beyond the last page." width="100%">
</p>

# TextStack

A free reader for your own books. Look up what you do not understand, discuss a chapter with your AI assistant, and keep what you learn with the book.

[Open the web app](https://textstack.app) · [Get it on Google Play](https://play.google.com/store/apps/details?id=app.textstack.mobile) · [Read the docs](https://docs.textstack.app) · [See what changed](https://textstack.app/en/changelog)

<p align="center">
  <img src="docs/assets/demo.gif" alt="TextStack: select a phrase in the reader, get a short contextual explanation" width="800">
</p>

## Think with your books in ChatGPT

Connect TextStack to ChatGPT or Claude. The assistant resumes your book with your highlights, discusses it with you, and saves your conclusions with the book. It also puts your next book on your "Want to read" list and saves new words to your vocabulary. [Watch the demo with sound off](https://textstack.app/media/chatgpt-demo.mp4), or [connect your assistant](https://textstack.app/en/mcp).

<p align="center">
  <img src="docs/assets/chatgpt-demo.gif" alt="ChatGPT with TextStack: it resumes 1984 with two highlights, saves the discussion, adds Brave New World to Want to read, and saves three words" width="800">
</p>

## Get TextStack

- **Web**: [textstack.app](https://textstack.app). You can start as a guest, with no sign-up.
- **Android**: [Google Play](https://play.google.com/store/apps/details?id=app.textstack.mobile).
- **Self-host**: see [Run locally](#run-locally).

## Features

| Feature | Description |
|---|---|
| **Library** | Add your own EPUB, MOBI, AZW3, FB2, CBZ or PDF, and read it at once. |
| **Reading screen** | Light, sepia and dark themes, fonts, bookmarks, highlights with notes, keyboard page turns, reading stats. |
| **Explain and translate** | Select a word or a phrase. The short explanation or translation fits the book. |
| **Vocabulary review** | TextStack saves a word with its sentence, and shows it again with spaced repetition. |
| **Read aloud** | Listen to a word or a passage. |
| **Sync, and offline on Android** | Your place, highlights and notes are the same on each device. On Android, a book on the phone opens with no network. |
| **AI assistant (MCP)** | Connect your own assistant to your library. See the next section. |

## Read with your AI assistant

TextStack is a [Model Context Protocol](https://modelcontextprotocol.io) server, so an assistant you already use (Claude, ChatGPT, Cursor) can work with your books:

1. **Share**: the assistant finds the book in your library, and reads only the chapters that you share.
2. **Discuss**: ask about the chapter, an argument or a hard passage.
3. **Save back**: the assistant saves conclusions, highlights and discussion checkpoints with the book, and new words to your vocabulary.

You need an account to connect an assistant.

Setup, tools and auth: [docs/reference/mcp.md](docs/reference/mcp.md).

## Run locally

From a clone to a book open in the reader, in about 20 minutes: [docs/start/run-locally.md](docs/start/run-locally.md).

## Project map

```text
apps/
  web/                 Web app (also the Android app's UI)
  android/             Android shell (Capacitor) around the web app
  browser-extension/   Chrome article clipper
  admin/               Admin shell (retained for now)
backend/               API and background worker
database/              SQL schema and migrations
packages/
  reader/              Shared book renderer and reader protocol
  shared/              API client, types and other shared logic
tools/
  brand/               The Odyssey mark, and the script that makes every icon from it
  docs-site/           Documentation website builder
  checks/              Repository checks and changelog generation
  dependencies/        Dependency updates and drift reports
  import/              Book import helpers
infra/
  nginx/               Server configuration
  scripts/             Deployment, backups and operational helpers
tests/                 Backend tests
docs/                  Documentation
```

Start with the web reader's [page](apps/web/src/pages/ReaderPage.tsx) and
[host](apps/web/src/reader/ReaderHost.tsx). Its shared renderer lives in
[`packages/reader`](packages/reader/README.md). On Android, device storage and sync live in
[`apps/web/src/platform/android/`](apps/web/src/platform/android/README.md). Tool commands: [`tools/README.md`](tools/README.md).

## Documentation

- [Docs index](docs/README.md) and [architecture](docs/architecture/index.md)
- [Deployment](docs/internal/ops/deployment.md), [backup and restore](docs/internal/ops/backup.md), [incident runbook](docs/internal/ops/incident-runbook.md)
- [Changelog](https://textstack.app/en/changelog), and [the history before 2026-11-11](CHANGELOG.md)

## Contributing

Bug reports, ideas and PRs are welcome. Read [CONTRIBUTING.md](.github/CONTRIBUTING.md) first, or [open an issue](https://github.com/mrviduus/textstack/issues/new/choose).

## License

[GNU AGPL v3.0](LICENSE) © 2026 Vasyl Vdovychenko. Free to use, modify and self-host. If you run a modified version as a network service, you must publish your changes under the same license.

A commercial license is available for organizations that cannot use AGPL (proprietary forks, hosted commercial services). Contact: mrviduus@gmail.com.

- Typography rules ported from the [Standard Ebooks tools](https://github.com/standardebooks/tools) (GPL v3)
- Edge TTS: used under Microsoft's Edge Read Aloud terms
- Third-party dependencies: their respective licenses

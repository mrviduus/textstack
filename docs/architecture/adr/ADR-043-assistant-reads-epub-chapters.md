# ADR-043 — The assistant reads a chapter from the stored EPUB

**Status:** Accepted (owner, 2027-01-01) · **Date:** 2027-01-01 · **Amends:** [ADR-033](ADR-033-client-is-the-only-parser.md) (Decision 1, "It never opens a book", and Decision 2, "The assistant reads a chapter only when the reader shares it") · **Keeps:** the table of contents of the reading screen, and its chapter keys

## Context

ADR-033 removed the parser of the server. It read EPUB and PDF only, and it divided a book into chapters by a rule of its own. Since then an
assistant reads a chapter only after the reader shares it from the reading screen.

The owner wants the assistant to prepare a chapter before they read it, for example to mark the passages to notice. To
share each chapter by hand is too much work. The assistant must not tell what happens later in the book.

The file of the book is on the server already. The reading screen sends the table of contents of each file.

## Decision

1. **The server reads one chapter of an EPUB when the assistant asks for it, and keeps no text.**
   `GET /me/v2/books/{id}/chapters/{chapterKey}/text`, the MCP tool `get_my_chapter`. There is no table, no cache and no job.
2. **The chapters stay those of the reading screen.** `EpubText` follows the rule of `packages/reader/src/chapters.mjs`. It gives text only when
   the entry of the book has the title and the file that the reading screen sent. If not, it gives no text, never the text of another chapter.
   A change of one file must go with a change of the other.
3. **No spoilers by default, and the server holds the limit.** The assistant gets what the reader has read, the chapter they
   are in and the next one. Chapters that start in the same file count as one step; a chapter that starts after the reader's place is marked as not read. When a chapter is more than a quarter of the
   book, the text stops a little after the reader's place (5% of the book). A finished book has no limit.
4. **The reader can permit more in the conversation.** The assistant then sends `readAhead: true`.
5. **The other formats, and an EPUB that does not parse, keep the old way**: the reader shares the chapter.

## Consequences

- The assistant works when the reading screen is closed.
- **Two places hold the chapter rule.** We compared them on 51 EPUB files of the owner: 2,286 chapters had the same text and none had other
  text. One book had pages that are not valid XML: the server gave no text for those chapters.
- The server cannot check that the reader said yes to `readAhead`. The assistant can also know a famous book without us.
- A book is untrusted. The server reads no DTD. It limits the size of a file (8 MB; 2 MB for the package
  document and the contents), of a request (32 MB), the number of files (10,000), the paths and the nesting. It reads one book at a time.
- "Discuss this chapter" still stores a copy of the chapter. To stop that for EPUB is the next step.

## Alternatives considered

- **The reading screen sends each chapter to the server.** Rejected: the server stores whole books again.
- **The bridge asks an open reading screen for the text.** Rejected: a phone stops the app in the background when the reader opens the chat.
- **A converter such as MarkItDown.** Rejected: it gives the text of the book, and not our chapters, and it needs Python.

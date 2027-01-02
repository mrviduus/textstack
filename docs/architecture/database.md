# How the database works

This page explains the TextStack database in plain words, with pictures. Read it from the top. Each part adds
one idea. The exact list of tables, keys and rules is in [the data model](data-model.md). That page is the
reference; this page is the explanation.

The colours are the same in every picture:

```mermaid
flowchart LR
    I["identity<br/>accounts and sign-ins"]:::identity
    R["reading<br/>books, files, positions, highlights"]:::reading
    W["words<br/>vocabulary cards"]:::words
    S["social<br/>friend requests"]:::social
    A["assistant<br/>what the reader shares with an assistant"]:::assistant
    O["ops<br/>logs of the server's calls to a language model"]:::ops
    F[("files on disk<br/>not in the database")]:::files
    I ~~~ R ~~~ W ~~~ S ~~~ A ~~~ O ~~~ F
    classDef identity fill:#E3EBF3,stroke:#4A6D92,color:#202622
    classDef reading fill:#E1F1E7,stroke:#236447,color:#202622
    classDef words fill:#F6EED6,stroke:#8F6B1E,color:#202622
    classDef social fill:#F5E6EB,stroke:#9A4F6A,color:#202622
    classDef assistant fill:#EAE6F2,stroke:#6A5794,color:#202622
    classDef ops fill:#EEEFEA,stroke:#58645C,color:#202622
    classDef files fill:#F7E7DB,stroke:#A05A34,color:#202622
```

## 1. The big picture

TextStack keeps two kinds of things on the server:

- **Rows in one PostgreSQL database**, `textstack_v2`. A row is one fact. For example: "this account exists",
  "this book is in this library", "the reader is on page 40 of this book".
- **Files on disk.** The bytes of a book file (the EPUB, the PDF) and the book's cover are in the folder
  `data/library`. Nobody can open that folder from the internet: only the API reads it. Avatars are in the folder
  `data/storage`. The database does not hold these bytes. It holds the name of the place where the bytes are.

The reader uses the web app or the Android app. The app talks to the API. Only the API and the Worker read and
write the database. The migrator changes its tables when a new version comes.

```mermaid
flowchart LR
    subgraph Devices["The reader's devices"]
        Web["Web app<br/>(browser)"]:::app
        Android["Android app<br/>(its own copy of the books,<br/>reads offline)"]:::app
    end
    API["API<br/>(ASP.NET Core)"]:::app
    Worker["Worker<br/>(cleans up once a day)"]:::app
    subgraph DB["Database textstack_v2 — 15 tables in 6 schemas"]
        I["identity"]:::identity
        R["reading"]:::reading
        W["words"]:::words
        S["social"]:::social
        A["assistant"]:::assistant
        O["ops"]:::ops
    end
    Lib[("data/library<br/>book files and covers")]:::files
    Sto[("data/storage<br/>avatars")]:::files
    Web -->|HTTPS| API
    Android -->|"HTTPS (sync)"| API
    API --> DB
    API --> Lib
    API --> Sto
    Worker --> DB
    Worker --> Lib
    Worker --> Sto
    style Devices fill:#F5F6F3,stroke:#7D897F,color:#202622
    style DB fill:#F5F6F3,stroke:#7D897F,color:#202622
    classDef app fill:#ffffff,stroke:#58645C,color:#202622
    classDef identity fill:#E3EBF3,stroke:#4A6D92,color:#202622
    classDef reading fill:#E1F1E7,stroke:#236447,color:#202622
    classDef words fill:#F6EED6,stroke:#8F6B1E,color:#202622
    classDef social fill:#F5E6EB,stroke:#9A4F6A,color:#202622
    classDef assistant fill:#EAE6F2,stroke:#6A5794,color:#202622
    classDef ops fill:#EEEFEA,stroke:#58645C,color:#202622
    classDef files fill:#F7E7DB,stroke:#A05A34,color:#202622
```

Two rules come from this picture:

1. **The server never reads the text of a book.** The app on the device opens the file and finds the chapters
   ([ADR-033](adr/ADR-033-client-is-the-only-parser.md)). The server keeps the file, the list of chapters that
   the app sends, and the facts about the reader.
2. **The Android app works with no network.** It keeps its own copy of the library on the phone. When the network
   is there, it sends its changes to the API and gets the changes of the other devices. That is the *sync*.

## 2. The 15 tables, in 6 schemas

A *schema* is a named group of tables inside one database. Each schema is one area of the app
([ADR-039](adr/ADR-039-domain-schemas.md)). The SQL in the code always names the schema: `identity.users`,
`reading.books`.

```mermaid
flowchart TB
    subgraph identity["identity — who the reader is"]
        direction TB
        users["users<br/>one account"]:::identity
        sessions["sessions<br/>one sign-in, key or assistant connection"]:::identity
    end
    subgraph reading["reading — the library and the reading"]
        direction TB
        books["books<br/>one book in a library"]:::reading
        book_files["book_files<br/>one exact file of a book"]:::reading
        reading_state["reading_state<br/>where the reader is in a book"]:::reading
        reading_sessions["reading_sessions<br/>one stretch of reading time"]:::reading
        annotations["annotations<br/>a highlight, a note or a bookmark"]:::reading
    end
    subgraph words["words — vocabulary and flashcards"]
        direction TB
        vocabulary_words["vocabulary_words<br/>one word"]:::words
        question_cards["question_cards<br/>one question about a book"]:::words
    end
    subgraph social["social — friends"]
        direction TB
        friend_requests["friend_requests<br/>one request between two readers"]:::social
        blocks["blocks<br/>one reader blocked another"]:::social
    end
    subgraph assistant["assistant — talks with an assistant about a book"]
        direction TB
        shared_chapters["shared_chapters<br/>a chapter shown to the assistant"]:::assistant
        discussion_checkpoints["discussion_checkpoints<br/>a saved stage of a talk"]:::assistant
        book_insight["book_insight<br/>a conclusion about a book"]:::assistant
    end
    subgraph ops["ops — for the people who run TextStack"]
        direction TB
        llm_traces["llm_traces<br/>one call to a language model"]:::ops
    end
    identity ~~~ reading
    words ~~~ assistant
    social ~~~ ops
    style identity fill:#E3EBF3,stroke:#4A6D92,color:#202622
    style reading fill:#E1F1E7,stroke:#236447,color:#202622
    style words fill:#F6EED6,stroke:#8F6B1E,color:#202622
    style social fill:#F5E6EB,stroke:#9A4F6A,color:#202622
    style assistant fill:#EAE6F2,stroke:#6A5794,color:#202622
    style ops fill:#EEEFEA,stroke:#58645C,color:#202622
    classDef identity fill:#ffffff,stroke:#4A6D92,color:#202622
    classDef reading fill:#ffffff,stroke:#236447,color:#202622
    classDef words fill:#ffffff,stroke:#8F6B1E,color:#202622
    classDef social fill:#ffffff,stroke:#9A4F6A,color:#202622
    classDef assistant fill:#ffffff,stroke:#6A5794,color:#202622
    classDef ops fill:#ffffff,stroke:#58645C,color:#202622
```

The ledger of the migrations, `public.schema_migrations`, is the 15th table. It is not an app table: it only
records which migrations ran.

## 3. Everything belongs to one account

Almost every row belongs to one account: the row holds the account's id in the column `user_id`. Three
exceptions link two accounts on purpose:

- a friend request names the two accounts (`from_user_id`, `to_user_id`);
- a book that a friend lets the reader read points at the friend's file (part 10);
- a log of a call to a language model (`llm_traces`) keeps the id with no link, so it stays after the account
  goes.

```mermaid
flowchart LR
    U(["users<br/>Anna's account"]):::identity
    U --> S["sessions<br/>Anna's phone, Anna's laptop"]:::identity
    U --> B["books<br/>Anna's books"]:::reading
    U --> V["vocabulary_words<br/>Anna's words"]:::words
    U --> FR["friend_requests<br/>sent by Anna or to Anna"]:::social
    B --> BF["book_files"]:::reading
    B --> AN["annotations"]:::reading
    B --> RSS["reading_sessions"]:::reading
    BF --> RS["reading_state"]:::reading
    B --> SC["shared_chapters"]:::assistant
    B --> DC["discussion_checkpoints"]:::assistant
    B --> BI["book_insight"]:::assistant
    B --> QC["question_cards"]:::words
    classDef identity fill:#E3EBF3,stroke:#4A6D92,color:#202622
    classDef reading fill:#E1F1E7,stroke:#236447,color:#202622
    classDef words fill:#F6EED6,stroke:#8F6B1E,color:#202622
    classDef social fill:#F5E6EB,stroke:#9A4F6A,color:#202622
    classDef assistant fill:#EAE6F2,stroke:#6A5794,color:#202622
```

How the database makes sure of this:

- A child row points at its parent with **two** columns, `(user_id, book_id)`, not only `book_id`. So a highlight
  of Anna cannot point at a book of Boris: the pair (Anna, Boris's book) does not exist.
- When an account is deleted, the database deletes every row of that account in the same statement
  (`ON DELETE CASCADE`). The API then deletes the account's files.

## 4. What a book is

This is the most important part. Four things are easy to mix up:

| Word | What it is | Where it is |
|---|---|---|
| **Book** | An entry in one reader's library: a title, an author, a cover. | a row of `reading.books` |
| **Book file** | One exact file of that book: these bytes, this format, this size. | a row of `reading.book_files` |
| **The bytes** | The file itself: the EPUB, the PDF. | a file under `data/library` |
| **Cover** | The picture of the book. | a file under `data/library`, next to the book's files |

```mermaid
flowchart LR
    Book["<b>book</b> (reading.books)<br/>title: Dune<br/>author: Frank Herbert<br/>origin: upload"]:::reading
    F1["<b>book file</b> (reading.book_files)<br/>dune.epub · epub · 1.2 MB<br/>sha256: 9f2c…<br/>is_current: no"]:::reading
    F2["<b>book file</b> (reading.book_files)<br/>dune-fixed.epub · epub · 1.3 MB<br/>sha256: 41ab…<br/>is_current: yes"]:::reading
    Bytes[("the bytes<br/>data/library/…")]:::files
    Cover[("the cover<br/>data/library/…")]:::files
    Book -->|"has one or more"| F1
    Book --> F2
    F2 -->|"server_storage_key"| Bytes
    Book -->|"cover_key"| Cover
    classDef reading fill:#E1F1E7,stroke:#236447,color:#202622
    classDef files fill:#F7E7DB,stroke:#A05A34,color:#202622
```

The details:

- **One book can have several files.** This comes from a guest merge: the guest's
  other files move to the same book of the account. Only one file of a book is *current* (`is_current`); the reading screen opens that
  one.
- **The same bytes are the same book.** The app computes the `sha256` (a fingerprint of the bytes) before the
  upload. If the reader's library already has a file with that fingerprint, the app opens that book and uploads
  nothing.
- **The formats:** epub, pdf, fb2, mobi, azw3, cbz, and html (a web page saved by the browser extension).
- **Where a book comes from** is in `books.origin`:
  - `upload`: the reader uploaded a file;
  - `clip`: the browser extension saved a web page;
  - `grant`: a friend lets the reader read the friend's book (part 10).
- **Removing a book hides it.** The app sets `books.removed_at`. The row and the bytes stay. The row tells the
  other devices that the book is gone. The account delete, or the guest cleanup, deletes them for good.
- **The chapters** are the list `book_files.toc`. The reading screen reads the file and sends this list. The
  server does not read the file.

## 5. What happens when the reader uploads a book

```mermaid
sequenceDiagram
    autonumber
    actor Reader
    participant App as App (web or Android)
    participant API
    participant DB as Database
    participant Disk as data/library
    Reader->>App: picks dune.epub
    App->>App: computes the sha256 of the bytes
    App->>API: GET /me/v2/books/by-sha256/{sha256}
    API->>DB: is there a book_files row with this sha256?
    alt the same bytes are already in the library
        API-->>App: that book
        App-->>Reader: opens the book, and uploads nothing
    else a new file
        App->>API: PUT /me/v2/books/{id} (title, author, the file's facts, the chapters)
        API->>DB: INSERT reading.books + reading.book_files
        loop each part of the file
            App->>API: PUT …/files/{fileId}/parts/{n}
            API->>Disk: stores the part
        end
        App->>API: POST …/files/{fileId}/content
        API->>API: checks the reader's space (quota)
        API->>Disk: joins the parts into one file
        API->>DB: book_files.server_storage_key = where the file is
        API-->>App: done
    end
```

The ids (`books.id`, `book_files.id`) are made by the app, not by the server. So the app can make a book offline
and send it later with the same id.

### A description from Open Library

When the file of a book has no description, the Worker (`DescriptionFillWorker`) looks the book up in Open
Library, a few books a minute, the newest first (#1877). It takes only uploads with an author (never a clip of a
web page, never a friend's copy). It takes a description only when the full title (the subtitle too: Volume 1 is
not Volume 2) and one of the authors match.

`books.description_lookup_at` is a lease. A claim sets it one hour ahead, so a run that stops or fails gives the
book back by itself. A description or "no match" sets it to `infinity`: the book is never asked again. The
description is written with a new `updated_at` (the library feed sends it), on the same `revision` (the first
open's `fillBookMeta` needs revision 1).

## 6. What happens when the reader reads

Two tables record reading. They answer two different questions:

| Table | The question | How many rows |
|---|---|---|
| `reading_state` | "Where is the reader in this book now?" | one per reader and book |
| `reading_sessions` | "When did the reader read, and how much?" | one per stretch of reading |

```mermaid
flowchart LR
    Open["The reader opens Dune"] --> Turn["turns pages"]
    Turn -->|"while the reader reads"| RS["reading_state<br/>the position (locator)<br/>book_fraction: 0.42<br/>frontier: the furthest point"]:::reading
    Turn -->|"when the reader stops"| RSS["reading_sessions<br/>started_at, ended_at<br/>duration, words read<br/>from 40% to 42%"]:::reading
    RSS --> Stats["the reading stats<br/>(minutes per day)"]
    RS --> Other["the other device<br/>opens at the same place"]
    classDef reading fill:#E1F1E7,stroke:#236447,color:#202622
```

- **The position** is a *locator*: a small JSON object that says where in the file the reader is. Its form is
  fixed: `{"version":1, "scheme": …, "value": …}`. The database checks the form (`is_locator()`).
- **The frontier** is the furthest point the reader has reached. A jump back to chapter 1 does not move it.
- **Two devices at once.** Each `reading_state` row has a `revision`, a number that goes up at each write. A
  write names the revision it read. If the row changed since then, the write loses: the device gets
  "409 Conflict" and the newer position, and shows that one.
- **A deleted book keeps its reading time.** When the book row goes, `reading_sessions.book_id` becomes empty, but
  the session stays: the stats do not lose the minutes.

## 7. Highlights, notes and bookmarks

All three are rows of the table `reading.annotations`:

- a **highlight**: a piece of text with a colour;
- a **note**: a highlight with `note_text`;
- a **bookmark**: an annotation with the colour `bookmark`.

A deleted highlight is not removed. It gets `deleted_at`, so the other devices learn about the delete in the
next sync and remove it too.

## 8. Words

A word that the reader saves on the reading screen becomes one row of `words.vocabulary_words`.

```mermaid
flowchart LR
    Tap["The reader taps a word<br/>in Dune"] --> Card["vocabulary_words<br/>word: 'spice'<br/>translation, definition<br/>examples: [the sentences]"]:::words
    Card --> Due["the review queue<br/>(next_review_at)"]
    Due --> Answer["the reader answers"]
    Answer -->|"the server moves the word"| Card
    classDef words fill:#F6EED6,stroke:#8F6B1E,color:#202622
```

- **One row per word.** The key is (account, language, `word_key`). "Spice" and "spice" are the same word.
- **The sentences** where the reader met the word are a list inside the row (`examples`), not a separate table.
- **The schedule** (`stage`, `interval_days`, `next_review_at`) says when the word comes back for a review. The
  server computes it.
- **An answer is applied once.** The row keeps the ids of its last 20 answers (`last_review_operation_ids`). If
  the app sends the same answer again (a lost response), the server sees the id and does not move the word twice.

**A flashcard** is a question and an answer about a book, from the reader or their assistant: one row of `words.question_cards`. It
has the same schedule as a word, but it belongs to a book. When the reader deletes the book, its flashcards go; the
saved words stay.

## 9. Accounts and sign-ins

```mermaid
flowchart TB
    U["users<br/>one account: email, name, password hash,<br/>Google or Apple id, Telegram chat,<br/>'Want to read' list, is_guest"]:::identity
    U --> R["sessions · kind reader<br/>the app on a phone or a browser"]:::identity
    U --> AD["sessions · kind admin<br/>the admin panel"]:::identity
    U --> K["sessions · kind mcp_key<br/>a key tsk_…<br/>for the reader's assistant"]:::identity
    U --> G["sessions · kind mcp_oauth<br/>an assistant connected by OAuth<br/>(Claude, ChatGPT)"]:::identity
    classDef identity fill:#E3EBF3,stroke:#4A6D92,color:#202622
```

- **A guest is a real account** with `is_guest = true`. A reader can read and upload with no sign-up. When the
  guest creates an account, the same row becomes the account. When the guest signs in to an account that exists,
  the guest's rows move into it (the *merge*), and the guest row goes.
- **The "Want to read" list** is a JSON list inside `users.wishlist`. It is not a table.
- **A password is never stored.** Only its hash is, in `users.password_hash`.
- **Every token is stored as a hash.** The database never holds a token that works.
- **One table for every way in.** A sign-in on a phone, a key and an assistant connection are all rows of
  `sessions`. So "sign out everywhere" and a password reset are one statement on one table
  ([ADR-038](adr/ADR-038-one-sessions-table.md)).

### How a sign-in stays alive

A sign-in gives the app two tokens: an *access token* that works for 60 minutes, and a *refresh token* that gets
new ones. The database stores only the refresh token's hash. When the app refreshes, the old row is spent and a
new row comes, in the same *family*. A family lives 90 days at most; then the reader signs in again. The new
row also takes the phone's push token (part 10).

```mermaid
sequenceDiagram
    autonumber
    participant App
    participant API
    participant S as identity.sessions
    App->>API: sign in (email + password)
    API->>S: new row, family F, token hash h1
    API-->>App: access token + refresh token 1
    Note over App: later: the access token expired
    App->>API: refresh with token 1
    API->>S: row h1 is spent, and a new row h2 comes (family F, previous = h1)
    API-->>App: access token + refresh token 2
    Note over App,S: someone sends token 1 again (a copy of the token?)
    App->>API: refresh with token 1
    API->>S: h1 is spent, and its successor is older than 30 s → delete the whole family F
    API-->>App: 401: sign in again
```

### How a device signs in with a code (the device flow)

The browser extension and the assistant tool on a computer sign in with a code. The device shows a short code,
and the reader types it on a signed-in page. The waiting sign-in is a `sessions` row too:

```mermaid
stateDiagram-v2
    direction LR
    [*] --> pending: 1
    pending --> approved: 2
    pending --> denied: 3
    approved --> active: 4
    pending --> [*]: 5
    approved --> [*]: 6
    denied --> [*]: 7
```

| Step | What happens |
|---|---|
| 1 | The device asks for a code. A row comes with `status = pending`, no account and no token. |
| 2 | The reader types the code on a signed-in page and approves. The row gets the reader's account. |
| 3 | The reader denies. The device gets "access denied". |
| 4 | The device asks again and gets its tokens. The row becomes the device's sign-in (`active`). |
| 5 | Nobody approved in 10 minutes. The daily cleanup deletes the row a day later. |
| 6 | The reader reset the password before the device asked again. The reset deletes the row. |
| 7 | A denied row stays until the daily cleanup deletes it, a day after its 10 minutes. |

Until it is `active`, the row has no token at all, so nothing can use it to sign in.

## 10. Friends, and a book a friend lets you read

### A friend request

```mermaid
stateDiagram-v2
    direction LR
    [*] --> pending: Anna sends
    pending --> accepted: Boris accepts
    pending --> cancelled: Boris declines
```

- There is no "friends" table. **Two readers are friends while the pair has an accepted request.** A unique
  index allows one accepted request per pair.
- A request can name a book ("Anna wants to read Dune together"). Then the accept also lets Anna read Boris's
  book (next section).
- A reader shows on the book cards of other readers only after turning on "Show me on book cards"
  (`users.discoverable`). The same holds for a friend.
- The book card finds its readers by a **soft key of the title**, the column `books.title_key` (#1875). Case,
  dashes, quotes, extra spaces and the subtitle after ":" do not count. So Boris's "System Design Interview –
  An Insider's Guide: Volume 2" shows on the card "System Design Interview - an Insider's Guide", marked as a
  similar book.

### A block

Anna can block Boris (`social.blocks`, one row). The block deletes their friendship and the requests that wait, and it
ends the books that they let each other read. Then neither finds the other on a book card or in the search, and a new
request answers 404, as for a hidden reader. Boris is not told. When Anna ends the block, nothing comes back by itself.

A report about a reader is an email to the founder. The database keeps no reports.

### How a friend request reaches Boris's phone

Boris sees a new request in three ways: a badge on the Profile tab, a notice while the app is open, and a *push*: a
system notification on his Android phone, also when TextStack is closed. A push goes through Firebase Cloud
Messaging (FCM), Google's service for pushes. FCM gives the app on each phone a *push token*. The app stores it on
its own sign-in: the column `sessions.push_token`.

```mermaid
sequenceDiagram
    autonumber
    participant P as Boris's phone
    participant API
    participant S as identity.sessions
    participant FCM as Firebase (FCM)
    P->>FCM: give me a push token
    FCM-->>P: push token t
    P->>API: PUT /me/v2/push-token (t + my refresh token)
    API->>S: the row of that refresh token gets push_token = t
    Note over P,S: later: Anna sends Boris a request
    API->>S: the push tokens of Boris's live sign-ins
    S-->>API: t
    API->>FCM: send "Anna wants to read Dune together" to t
    FCM-->>P: the notification shows
```

- **One sign-in is one phone**, so the token is a column of the sign-in row, not a table of its own.
- A refresh copies the token to the new row. A sign-out or a password reset deletes the row, so the token goes with
  it.
- When another account signs in on the same phone, the token moves to that account's row: the phone never gets
  the pushes of the account that was there before.
- When the app is gone from the phone, FCM answers "not found" for its token, and the API clears it.
- A guest gets no push. Without the server's FCM key (`FCM_SERVICE_ACCOUNT_JSON`), no push goes out.

### Letting a friend read a book

There is no table for this either. When Boris lets Anna read his Dune, Anna gets her own `books` row that points
at Boris's file. **The bytes are not copied.**

```mermaid
flowchart LR
    subgraph Boris["Boris's library"]
        BB["books<br/>Dune<br/>origin: upload"]:::reading
        BF["book_files<br/>dune.epub"]:::reading
    end
    subgraph Anna["Anna's library"]
        AB["books<br/>Dune<br/>origin: grant, from Boris"]:::reading
        AF["book_files<br/>points at Boris's file"]:::reading
    end
    Bytes[("data/library<br/>one copy of the bytes")]:::files
    BB --> BF
    AB --> AF
    BF --> Bytes
    AF --> Bytes
    classDef reading fill:#E1F1E7,stroke:#236447,color:#202622
    classDef files fill:#F7E7DB,stroke:#A05A34,color:#202622
```

- At most 50 friends can read one book.
- When Boris takes the book back, Anna's row gets `removed_at`, and the next sync removes it from her phone.
- The file counts only against Boris's space.
- `books.grant_mode` on Anna's row says what she sees. Empty or `book`: the book only. `together`: also Boris's
  highlights, notes, saved insights and flashcards of this book, read only.

### Showing a book on a public profile

A reader can show a book to anyone who has the link of their *public profile*. This is one column,
`books.published_at`: empty means private. The public sees the name and the photo of the reader, and the title, the
author and the cover of each published book. Nobody can open the file. A book from a friend cannot be public, and a
book that the reader removes is private again.

## 11. The assistant

A reader can connect their own *assistant* (Claude, ChatGPT) to TextStack through MCP, with a key or with OAuth.
The assistant then reads and writes some of the reader's data with the MCP tools:

| The assistant can… | Tools | Tables |
|---|---|---|
| see the library and a book's chapters | `search_my_library`, `get_my_book` | `books`, `book_files.toc` |
| tag books | `tag_my_books` | `books.tags` |
| edit the details of a book | `update_my_book` | `books.title`, `author`, `description`, `genre`, `published_year` |
| see the reading progress, and set it | `get_my_reading`, `get_book_progress`, `set_book_progress` | `reading_state` |
| see highlights, add one, change its note, delete one | `list_my_book_highlights`, `save_my_highlight`, `update_my_highlight`, `delete_my_highlight` | `annotations` |
| see the vocabulary, and add, change or delete words | `list_my_vocabulary`, `add_vocabulary_words`, `update_vocabulary_word`, `delete_vocabulary_word` | `vocabulary_words` |
| review the words that are due | `list_due_words`, `record_word_reviews` | `vocabulary_words` |
| see the flashcards of a book, add, review, change or delete them | `list_my_flashcards`, `add_flashcards`, `record_flashcard_reviews`, `update_flashcard`, `delete_flashcards` | `question_cards` |
| read a chapter that the reader shared, or save one that the reader gave it | `get_shared_chapter`, `share_chapter` | `shared_chapters` |
| read a chapter of an EPUB, from its file | `get_my_chapter` | `book_files`, `reading_state` |
| save, list and delete stages of the talk | `save_checkpoint`, `list_checkpoints`, `delete_checkpoint` | `discussion_checkpoints` |
| save and read conclusions | `save_insight`, `get_my_insights` | `book_insight` |
| send feedback: a GitHub issue in a private repository | `send_feedback` | none |
| find a book in Open Library, and see, add or remove books of "Want to read" | `find_book`, `list_want_to_read`, `add_to_want_to_read`, `remove_from_want_to_read` | `users.wishlist` (`find_book`: none) |

These are all 35 tools (`McpManifest.cs`).

The server keeps the text of a chapter only as a shared chapter: a copy that the reader chose to give.
`get_my_chapter` reads a chapter from the file of an EPUB, and no table keeps it (ADR-043).

```mermaid
flowchart LR
    Reader["The reader shares<br/>chapter 3 of Dune"] --> SC["shared_chapters<br/>a copy of the chapter's text<br/>and the reader's notes"]:::assistant
    SC --> Talk["the talk, in the reader's<br/>own assistant"]:::app
    Talk --> DC["discussion_checkpoints<br/>a saved stage: thoughts,<br/>suggestions, open questions"]:::assistant
    Talk --> BI["book_insight<br/>a conclusion about the book<br/>or a chapter"]:::assistant
    classDef assistant fill:#EAE6F2,stroke:#6A5794,color:#202622
    classDef app fill:#ffffff,stroke:#58645C,color:#202622
```

- A shared chapter is a copy made at that moment. A later change to the book does not change it.
- The talk itself happens in the assistant, outside TextStack. TextStack does not store it.

### llm_traces: the server's own calls to a language model

Some features of TextStack call a language model from the server: "Explain" (a word in its sentence) and
"Translate". Each such call is one row of `ops.llm_traces`: the model, the tokens, the cost and the time, and the
text. The talk with the reader's assistant does not write this table.

- `llm_traces` is the only table with no link to `users`. A row stays after its account is deleted, for the cost
  history.
- The daily cleanup removes the text after 30 days. The numbers stay.

## 12. How the other device learns about a change (sync)

Each book, annotation and word has a `revision` and an `updated_at`. A device asks: "what changed after my last
cursor?" The API answers with the changed rows, deletes included.

```mermaid
sequenceDiagram
    participant Phone
    participant API
    participant DB as Database
    participant Laptop
    Phone->>API: PUT a highlight (with the id the phone made)
    API->>DB: INSERT reading.annotations, revision 1
    Laptop->>API: GET /me/v2/annotations/changes?cursor=…
    API->>DB: rows of this reader changed after the cursor
    API-->>Laptop: the new highlight + a new cursor
```

- **A write is safe to send twice.** The network can fail after the server stored a write, so the app sends it
  again. A highlight, a book or a word carries the id that the app made, so the second write finds the same row.
  A shared chapter, a checkpoint and a word answer carry an *operation id*, and a reading session carries the id
  of the session (`client_session_id`). The server stores each of them once.
- **A delete is a mark, not a removal** (`deleted_at`, `removed_at`), so the change feed can carry it.

## 13. When rows go away

There are two ways: the reader does something, or the daily cleanup runs.

```mermaid
flowchart LR
    Reader(["The reader"]):::app -->|"at once"| Now["the row is deleted,<br/>or marked as deleted"]:::app
    Worker(["The Worker<br/>once a day"]):::app -->|"after a time"| Old["old rows and old files<br/>are deleted"]:::app
    classDef app fill:#ffffff,stroke:#58645C,color:#202622
```

**What the reader does:**

| The reader… | What happens in the database |
|---|---|
| closes the account | `DELETE identity.users`: every row of the account goes with it (cascade). Then the API deletes the account's files. |
| removes a book | `books.removed_at` is set. The row and the bytes stay, so the book can come back. |
| deletes a highlight or a word | `deleted_at` is set, so the other devices learn about it. |
| signs out | the session row goes. |

**What the daily cleanup does** (`RetentionCleanupWorker`):

| What | When it goes |
|---|---|
| sign-in rows (`sessions`, reader and admin) | 1 day after they expire, and only when their whole family has expired |
| device-flow sign-ins that nobody finished | 1 day after their 10 minutes |
| assistant connections by OAuth (`sessions`, `mcp_oauth`) | 1 day after they were revoked or expired |
| guests that hold nothing | after 30 days with no activity |
| guests with books or words | after 90 days with no activity, counted from 2026-11-24 |
| files on disk that no row names | after 1 hour (a younger file can be an upload in progress) |
| parts of an upload that never finished | after 1 day (this check runs every minute) |
| the text of the language-model logs (`llm_traces`) | after 30 days; the cost and token numbers stay |

## 14. Where to go next

- [The data model](data-model.md): every table, its keys, who writes it, and when its rows go.
- [database/README.md](../../database/README.md): how to add a migration, the schema rules, backups.
- [Sign-in and OAuth](auth.md): the tokens in more detail.
- The decisions: [ADR-031](adr/ADR-031-v2-schema.md) (the schema), [ADR-038](adr/ADR-038-one-sessions-table.md)
  (one sessions table), [ADR-039](adr/ADR-039-domain-schemas.md) (the schemas),
  [ADR-036](adr/ADR-036-friends-and-book-grants.md) (friends and grants), [ADR-041](adr/ADR-041-public-profiles.md) (public profiles).

# How TextStack works: a book's journey

Think of TextStack as a small library building. This page walks one book through it, room by room.
No code. Each room has a plain name here and a technical name you will meet later; the technical
name is given once, in brackets.

## The building

```mermaid
flowchart LR
    you(["You"])
    room["Reading room<br/>the app on your screen"]
    desk["Librarian's desk<br/>takes every request"]
    cat[("Catalogue<br/>what you have and where you are")]
    stacks[("Stacks<br/>the book files")]
    proc["Caretaker's room<br/>clears out old things"]
    ref["Reference desk<br/>explains a word"]
    door["Assistant's door<br/>for your AI assistant"]

    you --> room --> desk
    desk --> cat
    desk --> stacks
    desk --> ref
    proc --> cat
    proc --> stacks
    door --> desk
```

- **Reading room** (the web app and the Android app): where you see your library and read.
- **Librarian's desk** (the API): every request goes through it. It checks who you are.
- **Catalogue** (the database): the list of your books, your reading position, your highlights,
  your words.
- **Stacks** (file storage): the book files themselves.
- **Caretaker's room** (the worker): throws away expired cards and stray pieces of files. It works
  in the background and never opens a book.
- **Reference desk** (outside services): explains or translates a word, and reads text aloud.
- **Assistant's door** (the assistant bridge): a side door for your AI assistant. It needs a key.

Nothing reaches the catalogue or the stacks except through the desk or the caretaker's room.

## Scene 1. You add a book

```mermaid
flowchart LR
    you(["You"]) -->|"1. pick a file"| room["Reading room"]
    room -->|"2. hand it over"| desk["Librarian's desk"]
    desk -->|"3. put the file away"| stacks[("Stacks")]
    desk -->|"4. write a card"| cat[("Catalogue")]
    room -->|"5. send the list of chapters"| desk
    desk -->|"6. add it to the card"| cat
```

You pick a book file. The desk puts the file in the stacks and writes a card for it in the
catalogue. You can read at once: the reading room opens the file itself. The reading room is the
only place that opens a whole book. It sends the book's list of chapters to the desk, and the desk adds
the list to the card. Your assistant can also get a chapter (Scene 5).

This is [story 1](../stories/index.md).

## Scene 2. You open the book

```mermaid
flowchart LR
    you(["You"]) -->|"1. open"| room["Reading room"]
    room -->|"2. ask for the file"| desk["Librarian's desk"]
    desk -->|"3. fetch it"| stacks[("Stacks")]
    desk -->|"4. the book"| room
    room -->|"5. remember the place"| desk
    desk -->|"6. write it down"| cat[("Catalogue")]
```

The reading room gets the book's file and opens it. As you read, it tells the desk where you are,
and the desk writes your reading position in the catalogue.

On Android, the book's file stays on the phone, so the reading room opens it without asking the
desk at all. Your place is sent when there is a network. That is why reading works offline.

## Scene 3. You select a hard word

```mermaid
flowchart LR
    you(["You"]) -->|"1. select a word"| room["Reading room"]
    room -->|"2. what does it mean here?"| desk["Librarian's desk"]
    desk -->|"3. ask once"| ref["Reference desk"]
    desk -->|"4. keep the answer"| stacks[("Stacks")]
    desk -->|"5. the explanation"| room
```

The desk asks the reference desk for a short explanation that fits this book. It keeps the answer,
so the same question is never paid for twice. If the reference desk is closed, reading still works.

When you save the word, the desk adds it to your vocabulary in the catalogue.

This is [story 3](../stories/index.md).

## Scene 4. You come back on another device

```mermaid
flowchart LR
    you(["You, on a second device"]) -->|"1. sign in"| room["Reading room"]
    room -->|"2. what do I have?"| desk["Librarian's desk"]
    desk -->|"3. read the cards"| cat[("Catalogue")]
    desk -->|"4. books, position, highlights, words"| room
```

The catalogue is the memory. A new device asks the desk, and the desk reads your cards: your
books, your reading position, your highlights, your words.

This is [story 2](../stories/index.md).

## Scene 5. Your assistant comes in

```mermaid
flowchart LR
    you(["You"]) -->|"1. share a chapter"| room["Reading room"]
    room -->|"2. send the chapter's text"| desk
    ai(["Your assistant"]) -->|"3. knock, with the key"| door["Assistant's door"]
    door -->|"4. pass the request on"| desk["Librarian's desk"]
    desk -->|"5. check the key, read what is allowed"| cat[("Catalogue")]
    desk -->|"6. the chapter, earlier thoughts"| door
```

Your assistant never walks into the building. It knocks at its own door with the key you gave it.
The door only passes requests on. The desk checks the key and decides what the assistant can see.
That is your own books, the chapters you shared, and what you worked out before.
The reading room sends a chapter's text only when you share that chapter. For an EPUB, the desk can
also take one chapter from the book in the stacks and give it to your assistant. It keeps no copy, and it stops
after the next chapter, so the assistant does not spoil the book. You can permit more.

What you and the assistant conclude is saved back the same way, through the desk.

This is [story 5](../stories/index.md).

## Scene 6. A change arrives

```mermaid
flowchart LR
    c(["Contributor"]) -->|"1. offer a change"| pr["Pull request"]
    pr -->|"2. checks run"| ci["Checks"]
    m(["Maintainer"]) -->|"3. accept"| pr
    pr -->|"4. goes live by itself"| lib["The building"]
```

The building changes while it stays open. A contributor offers a change, the checks run by
themselves, a maintainer accepts it, and it goes live with no one copying files by hand.

This is [story 8](../stories/index.md). To do it yourself: [Ship a first pull request](../start/first-pr.md).

## Words used here

Every word for a thing you work with (book, library, reading position, highlight, word, insight)
is in the [glossary](../glossary.md).

## Go deeper

- [The parts, by their technical names](index.md)
- [The same journeys, request by request](flows.md)
- [The data](data-model.md)

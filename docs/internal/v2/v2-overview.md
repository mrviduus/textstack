# TextStack V2 architecture — start here

> **Historical (M6 done 2026-11-17).** The V2 program is finished: one database (`textstack_v2`), the V2 reader only, legacy dropped. Kept as the decision trail; current state: [`docs/STATUS.md`](../../STATUS.md).

**Architecture guide.** This page explains the boundaries of V2. It does not show the release state.
For the state now, read [STATUS](../../STATUS.md#v2--done). The program tracker
[#1013](https://github.com/mrviduus/textstack/issues/1013) is closed.
The [V2 plan](v2-plan.md) and [ADR-030](../../architecture/adr/ADR-030-two-databases-one-cutover.md) record how the rollout went.
The early schema drafts below are history, not the schema that runs today.

## Product and system boundary

Read a personal book locally, understand unfamiliar words without losing the reading flow, and carry
earlier thoughts into later book discussions. Account sync and explicit MCP sharing support that story;
they are not prerequisites for opening a locally retained EPUB.

The following is a target container-level view, not a diagram of everything currently implemented.

```mermaid
flowchart LR
    R[Reader]
    subgraph Device[Reader device]
        C[Web or Android client]
        E[Local reader core\nfoliate-js fork]
        L[(Local files and reading data)]
        C --> E
        C --> L
    end
    subgraph Server[Self-hosted server]
        A[.NET application\nLibrary, learning, discussion modules]
        M[MCP interface\nExisting bridge deployment retained initially]
        P[(PostgreSQL\nMetadata and reader data)]
        F[(Persistent filesystem\nSynced book files)]
        M --> A
        A --> P
        A --> F
    end
    X[External assistant / MCP host]
    B[Existing off-site R2 backups]
    R --> C
    R --> X
    C -->|Authenticated data/file sync| A
    X -->|Authenticated tool calls| M
    P -.->|Backup workflow| B
    F -.->|Backup workflow| B
```

Local reading still has an offline path when the server is unavailable. Network-dependent translation
or an external assistant may be unavailable then. Cloud backup is not the application's live file store.
The MCP host sends explicit tool arguments; TextStack does not receive its entire chat automatically.

## Backend modules: start with one application, not new microservices

| Module | Responsibility | Proposed owned records |
|---|---|---|
| Identity/access | Accounts, sessions and MCP authorization | Existing auth tables |
| Library | Owner book identity, file versions and file availability | `books`, `book_files` |
| Reading | Accepted position/frontier and saved quotations | `reading_state`, `annotations`; retained sessions/shelves reviewed separately |
| Learning | Word cards, contexts and review results | `vocabulary_words`, `vocabulary_examples`, `vocabulary_reviews` |
| Discussion | Explicit chapter snapshots and separate saved thoughts | `shared_chapters`, `discussion_checkpoints`; retain legacy insight/review contracts |

Module ownership means a clear write path, not a new process or generic repository framework.
Use existing application/infrastructure boundaries and accepted Dapper conventions. Cross-module
workflows require explicit transactions where relevant, not scattered writes from MCP handlers.

## Authoritative documents

| Question | Read |
|---|---|
| What is implemented? | [STATUS](../../STATUS.md#v2--done) and the closed [program tracker](https://github.com/mrviduus/textstack/issues/1013) |
| What is the current schema decision? | [ADR-031](../../architecture/adr/ADR-031-v2-schema.md); the migrations are in `database/migrations/` |
| How did the rollout go? | Historical [V2 plan](v2-plan.md) and [ADR-030](../../architecture/adr/ADR-030-two-databases-one-cutover.md) |
| What motivated the original model? | Historical [target model](v2-target-model.md), [schema overview](v2-schema-overview.md) and [draft SQL](v2-library-draft.sql); later ADRs and migrations supersede these drafts |
| How do discussion saves and retries work? | [Checkpoint PDD](mcp-discussion-checkpoints.md) |
| How did the old reader work? | Historical [open/resume trace](reader-open-resume.md) and [import gap](epub-import-v2-gap.md) |
| What governs the adopted engine? | [ADR-029](../../architecture/adr/ADR-029-foliate-for-v2-epub.md), [ADR-032](../../architecture/adr/ADR-032-one-engine-foliate-fork.md); the [prototype scope](epub-engine-prototype.md) is historical |
| What research is deferred? | [ADR-027](../../architecture/adr/ADR-027-retire-public-catalog.md) and [catalog inventory/plan](https://github.com/mrviduus/textstack/blob/f465e6b0afa9fa5df1cc1cc8ca816f1cd22f9e74/docs/internal/legacy/catalog-retirement-plan.md) |

These documents have different purposes; this page links them rather than duplicating their decisions.
Do not execute the deferred catalog plan as a prerequisite for V2.

## After V2

The program finished on 2026-11-17: the cutover ran, production has one database, and the legacy database is dropped.
This page has no open questions. New work is in [STATUS](../../STATUS.md) and in the GitHub issues.

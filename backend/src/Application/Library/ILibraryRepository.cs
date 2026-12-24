using Application.Common;
using Domain.Library;
using Npgsql;

namespace Application.Library;

/// <summary>
/// The V2 library (tables <c>books</c> + <c>book_files</c>, one aggregate; ADR-031). Every method is
/// scoped to <c>userId</c>: another user's ids read as "not found" and change nothing
/// (docs/architecture/data-access.md rule 7). Every write bumps <c>books.updated_at</c>, the
/// library feed's watermark (v2-sync-protocol.md "Pull and push").
/// </summary>
public interface ILibraryRepository
{
    /// <summary>The user's books that are not removed, newest first, each with its current file.</summary>
    Task<IReadOnlyList<Book>> ListAsync(Guid userId, CancellationToken ct);

    /// <summary>One of the user's books, removed or not, with its current file; null when not the user's.</summary>
    Task<Book?> GetAsync(Guid userId, Guid bookId, CancellationToken ct);

    /// <summary>Whether the book is the user's, removed or not.</summary>
    Task<bool> ExistsAsync(Guid userId, Guid bookId, CancellationToken ct);

    /// <summary>The format of <paramref name="fileId"/> when it is a version of the user's book, current or superseded (no toc read); else null.</summary>
    Task<string?> FileFormatAsync(Guid userId, Guid bookId, Guid fileId, CancellationToken ct);

    /// <summary>A version of the user's book, current or superseded; null when it is not one of this book's.</summary>
    Task<BookFile?> GetFileAsync(Guid userId, Guid bookId, Guid fileId, CancellationToken ct);

    /// <summary>
    /// The user's oldest book, not removed, whose current file has these bytes; null when none.
    /// Another user's identical file is not a duplicate.
    /// </summary>
    Task<Book?> FindBySha256Async(Guid userId, string sha256, CancellationToken ct);

    /// <summary>
    /// The user's books changed after <c>(since, afterId)</c>, removed ones included, ordered by
    /// <c>(updated_at, id)</c>, each with its current file: one page of the library feed. Only here does
    /// the file carry <see cref="BookFile.ChapterCount"/>.
    /// </summary>
    Task<IReadOnlyList<Book>> ListChangedAsync(Guid userId, DateTimeOffset since, Guid afterId, int limit, CancellationToken ct);

    /// <summary>
    /// Imports a book and its first file under <paramref name="userId"/>, replay-safe (#1065): the
    /// same import again is <see cref="ImportOutcome.Replayed"/> — as long
    /// as <paramref name="file"/> is any version of the stored book. Another live book of the user
    /// whose current file has these bytes wins (<see cref="ImportOutcome.DuplicateFile"/>); a book or
    /// file id held by anything else is <see cref="ImportOutcome.IdConflict"/>.
    /// </summary>
    Task<ImportResult> ImportAsync(Guid userId, Book book, BookFile file, CancellationToken ct);

    /// <summary>
    /// Replaces the book's metadata if the caller saw the latest (<paramref name="expectedRevision"/>):
    /// revision + 1. A stale edit loses and carries the stored book (owner decision 5).
    /// </summary>
    Task<RevisionedWrite<Book>> UpdateMetadataAsync(
        Guid userId, Guid bookId, BookMetadata metadata, long expectedRevision, CancellationToken ct);

    /// <summary>
    /// Overwrites one file version's TOC (ADR-033 P3: derived, unversioned, last writer wins; current or
    /// superseded, removed book or not). A change to the current file's TOC bumps <c>updated_at</c> (the feed carries
    /// <c>hasToc</c> and the chapter count), never <c>revision</c>. False when not the user's.
    /// </summary>
    Task<bool> SetTocAsync(Guid userId, Guid bookId, Guid fileId, string toc, CancellationToken ct);

    /// <summary>
    /// Hides the book (sets <c>removed_at</c>); false when not the user's or already removed. In the same
    /// transaction the book's live grants end (#1763): the owner's removal removes every friend's book too.
    /// </summary>
    Task<bool> RemoveAsync(Guid userId, Guid bookId, CancellationToken ct);

    /// <summary>
    /// Records that the server holds the bytes of the book's current file under <paramref name="storageKey"/>
    /// (PDD delta 4), if they fit: the user's stored bytes plus this file's stay within <paramref name="limitBytes"/>.
    /// Attaches of one user are serialized, so concurrent uploads cannot together pass the limit.
    /// Inside one transaction: lock, checks, the row update (uncommitted), then <paramref name="placeBytes"/>,
    /// then commit. A refused or lost attach places nothing; a failed place rolls the row back; a commit
    /// that fails after the place leaves bytes no row names, which the worker's orphan sweep deletes.
    /// Clears <c>content_removed_at</c> (no route sets it any more, #2095).
    /// </summary>
    Task<ContentAttachment> AttachContentAsync(
        Guid userId, Guid bookId, Guid fileId, string storageKey, long limitBytes, Action placeBytes, CancellationToken ct);

    /// <summary>The bytes the server holds for the user: the quota's "used" (owner decision 2). Granted books do not count.</summary>
    Task<long> StoredBytesAsync(Guid userId, CancellationToken ct);

    /// <summary>Points the book at its uploaded cover; the updated book, null when not the user's.</summary>
    Task<Book?> SetCoverAsync(Guid userId, Guid bookId, string coverKey, CancellationToken ct);


    /// <summary>Every key of the user's bytes, files and covers: what an account delete removes from disk (they may sit under another user's directory after a merge). Not the keys of a granted book: they are the owner's.</summary>
    Task<IReadOnlyList<string>> ListStorageKeysAsync(Guid userId, CancellationToken ct);

    /// <summary>
    /// Whether any file or cover, of any user, names the key. A granted book names its owner's bytes (#1763), so a
    /// caller that released a key deletes its bytes only when no row names it any more.
    /// </summary>
    Task<bool> IsStorageKeyNamedAsync(string key, CancellationToken ct);

    /// <summary>Cross-user, for the orphan sweep: every key a file or a cover names.</summary>
    Task<IReadOnlySet<string>> AllStorageKeysAsync(CancellationToken ct);
}

public enum AttachOutcome
{
    /// <summary><see cref="ContentAttachment.File"/> now has content.</summary>
    Attached,

    /// <summary>The current file already has content: nothing changed (a replay).</summary>
    AlreadyStored,

    /// <summary>The file is a superseded version: <see cref="ContentAttachment.File"/> is the current one (null: none).</summary>
    FileReplaced,

    /// <summary><see cref="ContentAttachment.Book"/> is the removed book.</summary>
    BookRemoved,

    /// <summary>The bytes do not fit: <see cref="ContentAttachment.Used"/> is what the user already stores.</summary>
    QuotaExceeded,

    /// <summary>No such book, or the file is not a version of it.</summary>
    NotFound,
}

public sealed record ContentAttachment(AttachOutcome Outcome, BookFile? File = null, Book? Book = null, long Used = 0);

/// <summary>The fields a client edits (<c>PATCH /books/{bookId}</c>); written whole.</summary>
public sealed record BookMetadata(
    string Title, string? Author, string? Language, string? Description, string? Genre, int? PublishedYear, string[] Tags);

public enum ImportOutcome
{
    Created,

    /// <summary>The book is already the user's and the file one of its versions: nothing changed.</summary>
    Replayed,

    /// <summary>Another live book of the user has these bytes as its current file: nothing changed.</summary>
    DuplicateFile,

    /// <summary>The book id, or the file id, belongs to something else (perhaps another user's): nothing changed.</summary>
    IdConflict,
}

/// <summary>The stored book (<see cref="ImportOutcome.Created"/>, <see cref="ImportOutcome.Replayed"/>), the duplicate, or null.</summary>
public sealed record ImportResult(ImportOutcome Outcome, Book? Book);

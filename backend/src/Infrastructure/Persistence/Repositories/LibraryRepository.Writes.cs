using Application.Common;
using Application.Library;
using Dapper;
using Domain.Library;
using Npgsql;

namespace Infrastructure.Persistence.Repositories;

// The metadata and version writes: import, metadata edit, file replacement, checkpoint opt-in, remove/restore.
public sealed partial class LibraryRepository
{
    // Two devices importing the same bytes at once: the second waits here, then sees the first's book.
    // No UNIQUE can say it (two books may hold the same bytes after a replacement), so a lock does.
    private const string LockImportOfBytes = "SELECT pg_advisory_xact_lock(hashtext(@userId::text || @sha256))";

    // Who already holds the import's ids. Reading another user's row only as a boolean: id_conflict.
    private const string SelectIdHolders = """
        SELECT (SELECT user_id FROM reading.books WHERE id = @bookId) AS book_owner,
               EXISTS (SELECT FROM reading.book_files WHERE id = @fileId) AS file_taken,
               EXISTS (SELECT FROM reading.book_files WHERE user_id = @userId AND book_id = @bookId AND id = @fileId) AS file_is_version
        """;

    private const string InsertBook = $"""
        INSERT INTO reading.books (id, user_id, title, author, language, description, genre, published_year, tags, cover_key, cover_updated_at, origin, checkpoint_saving_enabled, created_at, updated_at)
        VALUES (@Id, @UserId, @Title, @Author, @Language, @Description, @Genre, @PublishedYear, @Tags, @CoverKey, CASE WHEN @CoverKey IS NOT NULL THEN now() END, CAST(@Origin AS jsonb), @CheckpointSavingEnabled, now(), now())
        RETURNING {BookColumns}
        """;

    private const string InsertFile = $"""
        INSERT INTO reading.book_files (id, user_id, book_id, sha256, byte_size, original_name, format, page_count, toc, server_storage_key, is_current, created_at)
        VALUES (@Id, @UserId, @BookId, @Sha256, @ByteSize, @OriginalName, @Format, @PageCount, CAST(@Toc AS jsonb), @ServerStorageKey, true, now())
        RETURNING {FileColumns}
        """;

    public async Task<ImportResult> ImportAsync(Guid userId, Book book, BookFile file, CancellationToken ct)
    {
        if (file.BookId != book.Id)
            throw new ArgumentException("The file must belong to the book being imported.", nameof(file));
        (book.UserId, file.UserId) = (userId, userId);
        await using var tx = await dataSource.BeginAsync(ct);
        var conn = tx.Connection;
        await conn.ExecuteAsync(new CommandDefinition(LockImportOfBytes, new { userId, sha256 = file.Sha256 }, tx.Transaction, cancellationToken: ct));
        var (bookOwner, fileTaken, fileIsVersion) = await conn.QuerySingleAsync<(Guid?, bool, bool)>(new CommandDefinition(
            SelectIdHolders, new { userId, bookId = book.Id, fileId = file.Id }, tx.Transaction, cancellationToken: ct));
        if (bookOwner == userId && fileIsVersion)
            return new(ImportOutcome.Replayed, (await QueryBooksAsync(SelectBook, new { userId, bookId = book.Id }, tx.Transaction, ct)).Single());
        if (bookOwner is not null || fileTaken)
            return new(ImportOutcome.IdConflict, null);
        var duplicate = (await QueryBooksAsync(SelectOldestBySha256, new { userId, sha256 = file.Sha256 }, tx.Transaction, ct)).SingleOrDefault();
        if (duplicate is not null)
            return new(ImportOutcome.DuplicateFile, duplicate);
        var stored = await conn.QuerySingleAsync<Book>(new CommandDefinition(InsertBook, book, tx.Transaction, cancellationToken: ct));
        stored.CurrentFile = await conn.QuerySingleAsync<BookFile>(new CommandDefinition(InsertFile, file, tx.Transaction, cancellationToken: ct));
        await tx.CommitAsync(ct);
        return new(ImportOutcome.Created, stored);
    }

    private const string UpdateMetadataGuarded = $"""
        WITH b AS (
            UPDATE reading.books SET
                title = @Title, author = @Author, language = @Language, description = @Description, genre = @Genre,
                published_year = @PublishedYear, tags = @Tags, revision = revision + 1, updated_at = now(),
                -- #1917: a description the reader (or the file's first open) changed is never looked up in Open
                -- Library again: a cleared one stays cleared. SET reads the row as it was.
                description_lookup_at = CASE WHEN description IS DISTINCT FROM @Description THEN 'infinity' ELSE description_lookup_at END
            WHERE user_id = @userId AND id = @bookId AND revision = @expectedRevision AND removed_at IS NULL
            RETURNING {BookColumns}
        )
        {FromWrittenBook}
        """;

    public async Task<RevisionedWrite<Book>> UpdateMetadataAsync(
        Guid userId, Guid bookId, BookMetadata metadata, long expectedRevision, CancellationToken ct)
    {
        var args = new DynamicParameters(metadata);
        args.AddDynamicParams(new { userId, bookId, expectedRevision });
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var written = (await QueryBooksAsync(conn, UpdateMetadataGuarded, args, null, ct)).SingleOrDefault();
        // A second statement, not a UNION in the first: read in the update's snapshot, a loss to a
        // concurrent writer would show the row as it was before the winner.
        return written is not null ? new(true, written)
            : new(false, (await QueryBooksAsync(conn, SelectBook, new { userId, bookId }, null, ct)).SingleOrDefault());
    }

    // The row lock serializes two replacements of one book: without it both would find the same
    // current file, and the second insert would hit the one-current-file index.
    private const string LockBook = $"SELECT {BookColumns} FROM reading.books WHERE user_id = @userId AND id = @bookId FOR UPDATE";

    // Its own statement after the lock, so its snapshot sees the replacement the lock waited for (a
    // join in the locking SELECT would read the current file as it was before). file_is_this_books:
    // null, the id is free; true, a version of this book; false, another book's, perhaps another user's.
    // It comes first: Dapper maps an all-null split to null only after the first.
    private const string SelectCurrentFileAndIdHolder = """
        SELECT (SELECT (user_id, book_id) = (@userId, @bookId) FROM reading.book_files WHERE id = @fileId) AS file_is_this_books,
               f.id, f.user_id, f.book_id, f.sha256, f.byte_size, f.original_name, f.format, f.page_count, f.toc, f.toc IS NOT NULL AS has_toc,
               f.server_storage_key, f.content_removed_at, f.is_current, f.created_at
        FROM (SELECT 1) AS one
        LEFT JOIN reading.book_files f ON f.user_id = @userId AND f.book_id = @bookId AND f.is_current
        """;

    // The old version's bytes are released with its currency, so the quota is exact at commit: the key
    // is cleared here and returned for the caller to delete once this commits. The book lock above keeps
    // an attach out, so the key read in `old` is the one cleared.
    private const string SupersedeCurrentFile = $"""
        UPDATE reading.book_files SET is_current = false, server_storage_key = NULL
        FROM (SELECT id AS old_id, server_storage_key AS released_key FROM reading.book_files WHERE user_id = @userId AND book_id = @bookId AND is_current) old
        WHERE id = old.old_id
        RETURNING {FileColumns}, old.released_key
        """;

    private const string TouchBook = "UPDATE reading.books SET updated_at = now() WHERE user_id = @userId AND id = @bookId";

    public async Task<FileReplacement> ReplaceFileAsync(
        Guid userId, Guid bookId, BookFile file, Guid? replacesFileId, NpgsqlTransaction? tx, CancellationToken ct)
    {
        if (file.BookId != bookId)
            throw new ArgumentException("The file must belong to the book being replaced.", nameof(file));
        file.UserId = userId;
        var args = new { userId, bookId, fileId = file.Id };
        await using var unit = await dataSource.JoinOrBeginAsync(tx, ct);
        var conn = unit.Connection;
        var book = await conn.QuerySingleOrDefaultAsync<Book>(new CommandDefinition(LockBook, args, unit.Transaction, cancellationToken: ct));
        // A granted book keeps the version its owner shared (#1763).
        if (book is null || book.IsGrant) return new(FileReplaceOutcome.NotFound);
        var (isThisBooks, current) = (await conn.QueryAsync<bool?, BookFile, (bool?, BookFile?)>(
            new CommandDefinition(SelectCurrentFileAndIdHolder, args, unit.Transaction, cancellationToken: ct),
            (holder, f) => (holder, f), splitOn: "id")).Single();
        book.CurrentFile = current;
        // A replay first: the write it repeats landed, so it answers 200 even after the book was removed (M1.2 delta 3).
        if (current?.Id == file.Id) return new(FileReplaceOutcome.Replayed, current);
        if (book.RemovedAt is not null) return new(FileReplaceOutcome.BookRemoved, Book: book);
        if (isThisBooks == false) return new(FileReplaceOutcome.IdConflict);
        // A superseded version of this book, or a view of the current file that is stale.
        if (isThisBooks == true || current?.Id != replacesFileId) return new(FileReplaceOutcome.FileReplaced, current);

        var (superseded, releasedKey) = (await conn.QueryAsync<BookFile, string?, (BookFile?, string?)>(
            new CommandDefinition(SupersedeCurrentFile, args, unit.Transaction, cancellationToken: ct),
            (f, key) => (f, key), splitOn: "released_key")).SingleOrDefault();
        var inserted = await conn.QuerySingleAsync<BookFile>(new CommandDefinition(InsertFile, file, unit.Transaction, cancellationToken: ct));
        await conn.ExecuteAsync(new CommandDefinition(TouchBook, args, unit.Transaction, cancellationToken: ct));
        await unit.CommitAsync(ct);
        return new(FileReplaceOutcome.Replaced, inserted, superseded, ReleasedKey: releasedKey);
    }

    // The feed carries the current file's hasToc and chapterCount, so a TOC that changes on it bumps the
    // book's updated_at (never its revision: no metadata edit is refused for it). The same TOC again bumps nothing.
    // The "changed" test sits in the UPDATE's WHERE, so a writer that waited on the row lock re-checks it against
    // the row the other writer committed: two racing writers never both skip the bump.
    private const string SetToc = """
        WITH f AS (
            UPDATE reading.book_files SET toc = CAST(@toc AS jsonb)
            WHERE user_id = @userId AND book_id = @bookId AND id = @fileId AND toc IS DISTINCT FROM CAST(@toc AS jsonb)
            RETURNING is_current
        ), b AS (
            UPDATE reading.books SET updated_at = now()
            WHERE user_id = @userId AND id = @bookId AND EXISTS (SELECT FROM f WHERE is_current)
        )
        SELECT EXISTS (SELECT FROM f)
            OR EXISTS (SELECT FROM reading.book_files WHERE user_id = @userId AND book_id = @bookId AND id = @fileId)
        """;

    public async Task<bool> SetTocAsync(Guid userId, Guid bookId, Guid fileId, string toc, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteScalarAsync<bool>(new CommandDefinition(SetToc, new { userId, bookId, fileId, toc }, cancellationToken: ct));
    }

    private const string MarkRemoved = """
        UPDATE reading.books SET removed_at = now(), updated_at = now()
        WHERE user_id = @userId AND id = @bookId AND removed_at IS NULL
        """;

    // The removal revokes the book's grants in the same transaction (#1763): as the owner, every friend's
    // book goes; as a grantee, the grant ends (the friend's own book is the one just removed).
    private static readonly string RevokeForBook = BookGrantRepository.Revoke(
        $"({BookGrantRepository.GrantOfBook} AND b.origin->>'ownerUserId' = @userId::text) OR (b.user_id = @userId AND b.id = @bookId)");

    public async Task<bool> RemoveAsync(Guid userId, Guid bookId, CancellationToken ct)
    {
        var args = new { userId, bookId };
        await using var tx = await dataSource.BeginAsync(ct);
        var removed = await tx.Connection.ExecuteAsync(new CommandDefinition(MarkRemoved, args, tx.Transaction, cancellationToken: ct)) > 0;
        await tx.Connection.ExecuteAsync(new CommandDefinition(RevokeForBook, args, tx.Transaction, cancellationToken: ct));
        await tx.CommitAsync(ct);
        return removed;
    }

    // A granted book does not come back: its grant ended with the removal (#1763).
    private const string ClearRemoved = $"""
        UPDATE reading.books b SET removed_at = NULL, updated_at = now()
        WHERE user_id = @userId AND id = @bookId AND removed_at IS NOT NULL AND {NotGranted}
        """;

    public Task<bool> RestoreAsync(Guid userId, Guid bookId, CancellationToken ct) => ChangesOneAsync(ClearRemoved, new { userId, bookId }, ct);
}

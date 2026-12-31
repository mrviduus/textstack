using Application.Common;
using Application.Library;
using Dapper;
using Domain.Library;
using Npgsql;

namespace Infrastructure.Persistence.Repositories;

// The metadata writes: import, metadata edit, checkpoint opt-in, remove.
public sealed partial class LibraryRepository
{
    // Two devices importing the same bytes at once: the second waits here, then sees the first's book.
    // No UNIQUE can say it (two books may hold the same bytes after a merge), so a lock does.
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

    // The attach takes it: a removal in flight commits first and is seen.
    private const string LockBook = $"SELECT {BookColumns} FROM reading.books WHERE user_id = @userId AND id = @bookId FOR UPDATE";

    private const string TouchBook = "UPDATE reading.books SET updated_at = now() WHERE user_id = @userId AND id = @bookId";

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
        UPDATE reading.books SET removed_at = now(), published_at = NULL, updated_at = now()
        WHERE user_id = @userId AND id = @bookId AND removed_at IS NULL
        """;

    // The removal revokes the book's grants in the same transaction (#1763): as the owner, every friend's
    // book goes; as a grantee, the grant ends (the friend's own book is the one just removed).
    private static readonly string RevokeForBook = BookGrantRepository.Revoke(
        $"({BookGrantRepository.GrantOfBook} AND b.origin->>'ownerUserId' = @userId::text) OR (b.user_id = @userId AND b.id = @bookId)");

    // ADR-040: the row of a removed book stays (removed_at), so no cascade deletes its question cards: this does.
    private const string DeleteCards = "DELETE FROM words.question_cards WHERE user_id = @userId AND book_id = @bookId";

    public async Task<bool> RemoveAsync(Guid userId, Guid bookId, CancellationToken ct)
    {
        var args = new { userId, bookId };
        await using var tx = await dataSource.BeginAsync(ct);
        var removed = await tx.Connection.ExecuteAsync(new CommandDefinition(MarkRemoved, args, tx.Transaction, cancellationToken: ct)) > 0;
        await tx.Connection.ExecuteAsync(new CommandDefinition(RevokeForBook, args, tx.Transaction, cancellationToken: ct));
        await tx.Connection.ExecuteAsync(new CommandDefinition(DeleteCards, args, tx.Transaction, cancellationToken: ct));
        await tx.CommitAsync(ct);
        return removed;
    }
}

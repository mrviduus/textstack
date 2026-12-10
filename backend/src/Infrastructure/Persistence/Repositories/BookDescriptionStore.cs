using Dapper;
using TextStack.Search.Domain;
using TextStack.Search.Ports;

namespace Infrastructure.Persistence.Repositories;

/// <summary>
/// The database adapter of the search module's <see cref="IBookDescriptionStore"/> (#1877): the live books with no
/// description and no look in the catalog yet. A claim sets <c>description_checked_at</c>, so each book is asked once.
/// </summary>
public sealed class BookDescriptionStore(AppDataSource dataSource) : IBookDescriptionStore
{
    // The newest first: a book just uploaded gets its description soon; the old books follow, a few at a time.
    // SKIP LOCKED: two Workers never take the same book (only one runs: SingleInstanceLock).
    private const string Claim = """
        UPDATE reading.books b SET description_checked_at = now()
        WHERE (b.user_id, b.id) IN (
            SELECT user_id, id FROM reading.books
            WHERE removed_at IS NULL AND description_checked_at IS NULL AND coalesce(btrim(description), '') = ''
            ORDER BY created_at DESC
            LIMIT @limit
            FOR UPDATE SKIP LOCKED)
        RETURNING b.user_id, b.id AS book_id, b.title, b.author
        """;

    // Only when the book still has no description: a reader's own edit wins. A new revision and updated_at: the
    // library feed sends the book to the devices.
    private const string Save = """
        UPDATE reading.books SET description = @description, revision = revision + 1, updated_at = now()
        WHERE user_id = @UserId AND id = @BookId AND removed_at IS NULL AND coalesce(btrim(description), '') = ''
        """;

    private const string Release = "UPDATE reading.books SET description_checked_at = NULL WHERE user_id = @UserId AND id = @BookId";

    public async Task<IReadOnlyList<BookToDescribe>> ClaimAsync(int limit, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var rows = await conn.QueryAsync<(Guid UserId, Guid BookId, string Title, string? Author)>(new CommandDefinition(Claim, new { limit }, cancellationToken: ct));
        return [.. rows.Select(r => new BookToDescribe(r.UserId, r.BookId, r.Title, r.Author))];
    }

    public async Task SaveAsync(BookToDescribe book, string description, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await conn.ExecuteAsync(new CommandDefinition(Save, new { book.UserId, book.BookId, description }, cancellationToken: ct));
    }

    public async Task ReleaseAsync(BookToDescribe book, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await conn.ExecuteAsync(new CommandDefinition(Release, new { book.UserId, book.BookId }, cancellationToken: ct));
    }
}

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
    // Uploads only (the privacy policy says so: never a clip of a web page, never a friend's granted copy), and only
    // with an author: a book whose file could not be read waits until its first open fills the author (fillBookMeta).
    // SKIP LOCKED: two Workers never take the same book (only one runs: SingleInstanceLock).
    private const string Claim = """
        UPDATE reading.books b SET description_checked_at = now()
        WHERE (b.user_id, b.id) IN (
            SELECT user_id, id FROM reading.books
            WHERE removed_at IS NULL AND description_checked_at IS NULL AND coalesce(btrim(description), '') = ''
              AND origin->>'kind' = 'upload' AND coalesce(btrim(author), '') <> ''
            ORDER BY created_at DESC
            LIMIT @limit
            FOR UPDATE SKIP LOCKED)
        RETURNING b.user_id, b.id AS book_id, b.title, b.author
        """;

    // Only when the book still has no description: a reader's own edit wins. No new revision: the first open's
    // fillBookMeta needs revision 1, and the book card reads the description from the server.
    private const string Save = """
        UPDATE reading.books SET description = @description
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

using Dapper;
using TextStack.Search.Domain;
using TextStack.Search.Ports;

namespace Infrastructure.Persistence.Repositories;

/// <summary>
/// The database adapter of the search module's <see cref="IBookDescriptionStore"/> (#1877). A claim leases a book for
/// one hour (<c>description_lookup_at</c>): a run that stops or fails gives it back by itself. An answer ends the
/// lease for good ('infinity').
/// </summary>
public sealed class BookDescriptionStore(AppDataSource dataSource) : IBookDescriptionStore
{
    /// <summary>A claimed book that gets no answer (Open Library down, a stop) is asked again after this.</summary>
    public static readonly TimeSpan Lease = TimeSpan.FromHours(1);

    // The newest first: a book just uploaded gets its description soon; the old books follow, a few at a time.
    // Uploads only (the privacy policy says so: never a clip of a web page, never a friend's granted copy), and only
    // with an author: a book whose file could not be read waits until its first open fills the author (fillBookMeta).
    // The filter is the one of ix_books_description_lookup. SKIP LOCKED: two Workers never take the same book.
    private const string Claim = """
        UPDATE reading.books b SET description_lookup_at = now() + @lease
        WHERE (b.user_id, b.id) IN (
            SELECT user_id, id FROM reading.books
            WHERE removed_at IS NULL AND description_lookup_at IS DISTINCT FROM 'infinity'
              AND coalesce(btrim(description), '') = '' AND origin->>'kind' = 'upload' AND coalesce(btrim(author), '') <> ''
              AND coalesce(description_lookup_at, '-infinity') <= now()
            ORDER BY created_at DESC
            LIMIT @limit
            FOR UPDATE SKIP LOCKED)
        RETURNING b.user_id, b.id AS book_id, b.title, b.author
        """;

    // Only when the book still has no description and no reader's change ended the look (#1917): a reader's own edit
    // wins, a cleared one too. A new updated_at, so the library feed
    // sends the book to the devices; the same revision, so the first open's fillBookMeta (revision 1) still runs.
    private const string Save = """
        UPDATE reading.books SET description = @description, updated_at = now(), description_lookup_at = 'infinity'
        WHERE user_id = @UserId AND id = @BookId AND removed_at IS NULL AND coalesce(btrim(description), '') = ''
          AND description_lookup_at IS DISTINCT FROM 'infinity'
        """;

    private const string Done = "UPDATE reading.books SET description_lookup_at = 'infinity' WHERE user_id = @UserId AND id = @BookId";

    public async Task<IReadOnlyList<BookToDescribe>> ClaimAsync(int limit, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var rows = await conn.QueryAsync<(Guid UserId, Guid BookId, string Title, string? Author)>(new CommandDefinition(Claim, new { limit, lease = Lease }, cancellationToken: ct));
        return [.. rows.Select(r => new BookToDescribe(r.UserId, r.BookId, r.Title, r.Author))];
    }

    public async Task SaveAsync(BookToDescribe book, string description, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await conn.ExecuteAsync(new CommandDefinition(Save, new { book.UserId, book.BookId, description }, cancellationToken: ct));
    }

    public async Task NoMatchAsync(BookToDescribe book, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await conn.ExecuteAsync(new CommandDefinition(Done, new { book.UserId, book.BookId }, cancellationToken: ct));
    }
}

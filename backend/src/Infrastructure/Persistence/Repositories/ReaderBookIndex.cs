using Dapper;
using TextStack.Search.Domain;
using TextStack.Search.Ports;

namespace Infrastructure.Persistence.Repositories;

/// <summary>
/// The database adapter of the search module's <see cref="IReaderBookIndex"/> (#1876): the live books of friends and
/// of discoverable accounts, never the caller's, never a guest's. The same readers as the book card's.
/// </summary>
public sealed class ReaderBookIndex(AppDataSource dataSource) : IReaderBookIndex
{
    // The words match the soft key (dashes, quotes, spaces) or the full title (a subtitle word). One row per key: the
    // title of an own copy first (not a granted one), then the latest. The start of the title first, then friends.
    // ponytail: strpos scans the live books of other accounts (hundreds); pg_trgm when it grows or typos matter.
    private static readonly string Find = $"""
        WITH hits AS (
            SELECT b.user_id, b.title, b.author, b.title_key, b.updated_at, b.origin->>'kind' IS DISTINCT FROM 'grant' AS own
            FROM reading.books b
            WHERE b.removed_at IS NULL AND b.user_id <> @userId
              AND (strpos(b.title_key, @key) > 0 OR strpos(lower(b.title), lower(@words)) > 0)),
        visible AS (
            SELECT h.*, {FriendRepository.AreFriendsSql("u.id", "@userId")} AS is_friend, u.discoverable
            FROM hits h JOIN identity.users u ON u.id = h.user_id AND NOT u.is_guest)
        SELECT (array_agg(title ORDER BY own DESC, updated_at DESC))[1] AS title,
               (array_agg(author ORDER BY own DESC, updated_at DESC))[1] AS author,
               count(DISTINCT user_id)::int AS readers,
               count(DISTINCT user_id) FILTER (WHERE is_friend)::int AS friends
        FROM visible
        WHERE discoverable OR is_friend
        GROUP BY title_key
        ORDER BY bool_or(starts_with(title_key, @key)) DESC, 4 DESC, 3 DESC, 1
        LIMIT @limit
        """;

    public async Task<IReadOnlyList<ReaderBook>> FindAsync(Guid userId, string words, int limit, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var rows = await conn.QueryAsync<(string Title, string? Author, int Readers, int Friends)>(
            new CommandDefinition(Find, new { userId, words, key = TitleKey.Of(words), limit }, cancellationToken: ct));
        return [.. rows.Select(r => new ReaderBook(r.Title, r.Author, r.Readers, r.Friends))];
    }
}

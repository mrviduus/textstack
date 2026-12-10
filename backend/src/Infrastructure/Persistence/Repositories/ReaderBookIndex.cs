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
    // Who is visible is the card's rule (FriendRepository.Readers): friends, and discoverable accounts, never a guest,
    // never the caller (nor the caller's own book granted to a friend). Which titles match (#1876, privacy): a friend's
    // by any words of the soft key or of the full title; a stranger's only by the start of the key, from 3 letters, so
    // that short words never list a stranger's library. A title the caller has is left out ("In your library" shows
    // it). The counts are over the whole key, as the card counts its readers.
    // ponytail: strpos scans the live books of other accounts (hundreds); pg_trgm when it grows or typos matter.
    private static readonly string Find = $"""
        WITH visible AS (
            SELECT b.user_id, b.title, b.author, b.title_key, b.updated_at,
                   b.origin->>'kind' IS DISTINCT FROM 'grant' AS own, f.is_friend
            FROM reading.books b
            JOIN identity.users u ON u.id = b.user_id AND NOT u.is_guest
            CROSS JOIN LATERAL (SELECT {FriendRepository.AreFriendsSql("u.id", "@userId")} AS is_friend) f
            WHERE b.removed_at IS NULL AND b.user_id <> @userId
              AND b.origin->>'ownerUserId' IS DISTINCT FROM @userId::text
              AND (f.is_friend OR u.discoverable)),
        keys AS (
            SELECT title_key, bool_or(starts_with(title_key, @key)) AS starts
            FROM visible
            WHERE (is_friend AND (strpos(title_key, @key) > 0 OR strpos(lower(title), lower(@words)) > 0))
               OR (length(@key) >= {MinStrangerKey} AND starts_with(title_key, @key))
            GROUP BY title_key)
        SELECT (array_agg(v.title ORDER BY v.own DESC, v.updated_at DESC))[1] AS title,
               (array_agg(v.author ORDER BY v.own DESC, v.updated_at DESC))[1] AS author,
               count(DISTINCT v.user_id)::int AS readers,
               count(DISTINCT v.user_id) FILTER (WHERE v.is_friend)::int AS friends
        FROM keys k JOIN visible v ON v.title_key = k.title_key
        WHERE NOT EXISTS (SELECT FROM reading.books m WHERE m.user_id = @userId AND m.removed_at IS NULL AND m.title_key = k.title_key)
        GROUP BY k.title_key, k.starts
        ORDER BY k.starts DESC, 4 DESC, 3 DESC, 1
        LIMIT @limit
        """;

    /// <summary>A stranger's book shows from this many letters of the start of its title.</summary>
    public const int MinStrangerKey = 3;

    public async Task<IReadOnlyList<ReaderBook>> FindAsync(Guid userId, string words, int limit, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var rows = await conn.QueryAsync<(string Title, string? Author, int Readers, int Friends)>(
            new CommandDefinition(Find, new { userId, words, key = TitleKey.Of(words), limit }, cancellationToken: ct));
        return [.. rows.Select(r => new ReaderBook(r.Title, r.Author, r.Readers, r.Friends))];
    }
}

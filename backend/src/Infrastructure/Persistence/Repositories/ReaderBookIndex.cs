using System.Text.RegularExpressions;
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
    // never the caller (nor the caller's own book granted to a friend). Which titles match (#1925, word by word): each
    // word of the query starts a word of the full title, in any order ("sport betting" finds "Sports Betting"). A
    // stranger's title also starts with the query's first word, from 3 letters (#1876, privacy: short or inner words
    // never list a stranger's library). A title the caller has is left out ("In your library" shows it). The counts are
    // over the whole key, as the card counts its readers.
    // ponytail: the words of every visible title are split per query (hundreds of books); pg_trgm when it grows or
    // typos matter.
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
            FROM visible v
            WHERE NOT EXISTS (
                    SELECT FROM unnest(@words::text[]) w
                    WHERE NOT EXISTS (SELECT FROM unnest(regexp_split_to_array(lower(v.title), '{WordSeparators}')) t WHERE starts_with(t, w)))
              AND (is_friend OR (length(@key) >= {MinStrangerKey} AND starts_with(title_key, @first)))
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

    /// <summary>
    /// What splits a title into words in SQL (a POSIX class, the dashes and quotes TitleKey folds, guillemets, an ellipsis).
    /// <see cref="QueryWords"/> splits the query by the same marks, and more: a query word is never longer than the title's.
    /// </summary>
    private const string WordSeparators = "[[:space:][:punct:]–—‐‑‒―−‘’ʼ“”„«»…]+";

    // A compiled Regex, never [GeneratedRegex]: ARM64 (CLAUDE.md).
    private static readonly Regex Separators = new(@"[\s\p{P}\p{S}]+", RegexOptions.Compiled);

    /// <summary>The words of a query, lower case, as the title's are split (#1925).</summary>
    public static string[] QueryWords(string text) =>
        Separators.Split(text.ToLowerInvariant()).Where(w => w.Length > 0).ToArray();

    public async Task<IReadOnlyList<ReaderBook>> FindAsync(Guid userId, string words, int limit, CancellationToken ct)
    {
        var parts = QueryWords(words);
        // Only marks: no word to match (each title would).
        if (parts.Length == 0) return [];
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var rows = await conn.QueryAsync<(string Title, string? Author, int Readers, int Friends)>(
            new CommandDefinition(Find, new { userId, words = parts, first = parts[0], key = TitleKey.Of(words), limit }, cancellationToken: ct));
        return [.. rows.Select(r => new ReaderBook(r.Title, r.Author, r.Readers, r.Friends))];
    }
}

using Dapper;
using TextStack.Search.Domain;
using TextStack.Search.Ports;

namespace Infrastructure.Persistence.Repositories;

/// <summary>
/// The database adapter of the search module's <see cref="IReaderBookIndex"/> (#1876): the live books of
/// discoverable accounts, friends or not, never the caller's, never a guest's. The same readers as the book card's.
/// </summary>
public sealed class ReaderBookIndex(AppDataSource dataSource) : IReaderBookIndex
{
    // Who is visible is the card's rule (FriendRepository.Readers): discoverable accounts, friends or not, never a guest,
    // never the caller (nor the caller's own book granted to a friend). Which titles match (#1925, word by word): each
    // word of the query starts a word of the full title, in any order ("sport betting" finds "Sports Betting"). A
    // stranger's title also starts with the query's first word, of 3 letters or more (#1876, privacy: a short word never
    // lists a stranger's library; the words after the first one only narrow what that start finds). A title that starts
    // with the first word comes first. A title the caller has is left out ("In your library" shows it). The counts are
    // over the whole key, as the card counts its readers. The query and the titles are lower-cased and split by one
    // rule, in SQL (`WordSeparators`), so the two never disagree.
    // ponytail: the title of each visible book is split per query (hundreds of books); pg_trgm when it grows or typos
    // matter.
    private static readonly string Find = $"""
        WITH q AS (
            SELECT coalesce(array_agg(w), ARRAY[]::text[]) AS words FROM unnest(regexp_split_to_array(lower(@text), '{WordSeparators}')) w WHERE w <> ''),
        visible AS (
            SELECT b.user_id, b.title, b.author, b.title_key, b.updated_at,
                   array_remove(regexp_split_to_array(lower(b.title), '{WordSeparators}'), '') AS title_words,
                   b.origin->>'kind' IS DISTINCT FROM 'grant' AS own, f.is_friend
            FROM reading.books b
            JOIN identity.users u ON u.id = b.user_id AND NOT u.is_guest AND u.discoverable
            CROSS JOIN LATERAL (SELECT {FriendRepository.AreFriendsSql("u.id", "@userId")} AS is_friend) f
            WHERE b.removed_at IS NULL AND b.user_id <> @userId
              AND b.origin->>'ownerUserId' IS DISTINCT FROM @userId::text
              AND NOT {FriendRepository.BlockedSql("u.id", "@userId")}),
        keys AS (
            SELECT title_key, bool_or(starts_with(v.title_words[1], q.words[1])) AS starts
            FROM visible v
            CROSS JOIN q
            WHERE cardinality(q.words) > 0
              AND NOT EXISTS (
                    SELECT FROM unnest(q.words) w
                    WHERE NOT EXISTS (SELECT FROM unnest(v.title_words) t WHERE starts_with(t, w)))
              AND (is_friend OR (length(q.words[1]) >= {MinStrangerKey} AND starts_with(v.title_words[1], q.words[1])))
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
    /// What splits a title and a query into words (#1925), in SQL for both: white space and the no-break space,
    /// punctuation, the dashes and quotes TitleKey folds (the backtick too), guillemets, an ellipsis. A query of marks
    /// only has no word: it matches nothing.
    /// </summary>
    private const string WordSeparators = "[[:space:][:punct:]\u00a0`–—‐‑‒―−‘’ʼ“”„«»…]+";

    public async Task<IReadOnlyList<ReaderBook>> FindAsync(Guid userId, string words, int limit, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var rows = await conn.QueryAsync<(string Title, string? Author, int Readers, int Friends)>(
            new CommandDefinition(Find, new { userId, text = words, limit }, cancellationToken: ct));
        return [.. rows.Select(r => new ReaderBook(r.Title, r.Author, r.Readers, r.Friends))];
    }
}

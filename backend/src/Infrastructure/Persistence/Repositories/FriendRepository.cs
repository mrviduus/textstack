using Application.Friends;
using Dapper;
using TextStack.Search.Domain;

namespace Infrastructure.Persistence.Repositories;

/// <summary>
/// Dapper implementation of <see cref="IFriendRepository"/>: <c>friend_requests</c> and <c>users.discoverable</c>.
/// Two accounts are friends while the pair has an accepted request (#1777: no friendships table). To remove
/// a friend is to delete the requests of the pair (<see cref="RemoveAsync"/>).
/// </summary>
public sealed class FriendRepository(AppDataSource dataSource) : IFriendRepository
{
    // A pair is keyed (least, greatest): the one-pending and the one-accepted indexes read it so.
    private const string SamePair = "least(from_user_id, to_user_id) = least(@FromUserId, @ToUserId) AND greatest(from_user_id, to_user_id) = greatest(@FromUserId, @ToUserId)";

    /// <summary>SQL: <paramref name="a"/> and <paramref name="b"/> (SQL constants, never input) are friends. Reads ix_friend_requests_pair_accepted.</summary>
    internal static string AreFriendsSql(string a, string b) =>
        $"EXISTS (SELECT FROM social.friend_requests fr WHERE fr.status = 'accepted' AND least(fr.from_user_id, fr.to_user_id) = least({a}, {b}) AND greatest(fr.from_user_id, fr.to_user_id) = greatest({a}, {b}))";

    /// <summary>SQL: one of <paramref name="a"/> and <paramref name="b"/> (SQL constants, never input) blocked the other (0048).</summary>
    internal static string BlockedSql(string a, string b) =>
        $"EXISTS (SELECT FROM social.blocks x WHERE (x.blocker_user_id = {a} AND x.blocked_user_id = {b}) OR (x.blocker_user_id = {b} AND x.blocked_user_id = {a}))";

    /// <summary>SQL: FROM and WHERE of the friends of @userId, each as <c>u</c> (a users row).</summary>
    internal const string FromFriendsOfUser = """
        FROM social.friend_requests fr JOIN identity.users u ON u.id = CASE WHEN fr.from_user_id = @userId THEN fr.to_user_id ELSE fr.from_user_id END
        WHERE fr.status = 'accepted' AND (fr.from_user_id = @userId OR fr.to_user_id = @userId)
        """;

    private static readonly string AreFriends = AreFriendsSql("@FromUserId", "@ToUserId");

    private const string RequestColumns = "id, from_user_id, to_user_id, ol_work_key AS work_key, book_title, status, created_at";

    private static readonly string List = $"""
        SELECT discoverable, messages_read_through FROM identity.users WHERE id = @userId;
        SELECT u.id AS user_id, u.name, u.picture AS avatar_url, true AS is_friend
        {FromFriendsOfUser}
        ORDER BY u.name NULLS LAST, u.id;
        SELECT r.id, r.from_user_id, r.to_user_id, r.book_title, r.status, r.created_at, u.name AS from_name, u.picture AS from_avatar_url
        FROM social.friend_requests r JOIN identity.users u ON u.id = r.from_user_id
        WHERE r.to_user_id = @userId AND r.status = 'pending' AND NOT {BlockedSql("r.from_user_id", "@userId")}
        ORDER BY r.created_at DESC, r.id;
        SELECT id, from_user_id, to_user_id, status, created_at FROM social.friend_requests
        WHERE from_user_id = @userId AND status = 'pending'
        ORDER BY created_at DESC, id;
        SELECT u.id AS user_id, u.name, u.picture AS avatar_url
        FROM social.blocks x JOIN identity.users u ON u.id = x.blocked_user_id
        WHERE x.blocker_user_id = @userId
        ORDER BY x.created_at DESC, u.id;
        """;

    public async Task<FriendsOverview> ListAsync(Guid userId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var grid = await conn.QueryMultipleAsync(new CommandDefinition(List, new { userId }, cancellationToken: ct));
        var (discoverable, readThrough) = await grid.ReadSingleOrDefaultAsync<(bool, int?)>();
        var friends = (await grid.ReadAsync<FriendAccount>()).AsList();
        var incoming = (await grid.ReadAsync<FriendRequest>()).AsList();
        var outgoing = (await grid.ReadAsync<FriendRequest>()).AsList();
        var blocked = (await grid.ReadAsync<FriendAccount>()).AsList();
        return new FriendsOverview(discoverable, friends, incoming, outgoing, readThrough, blocked);
    }

    private const string Founder = """
        SELECT u.id AS user_id, u.name, u.picture AS avatar_url,
               EXISTS (SELECT FROM reading.books b WHERE b.user_id = u.id AND b.published_at IS NOT NULL AND b.removed_at IS NULL) AS has_profile
        FROM identity.users u WHERE lower(u.email) = lower(@email) AND NOT u.is_guest
        """;

    public async Task<FounderAccount?> FounderAsync(string email, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<FounderAccount>(new CommandDefinition(Founder, new { email }, cancellationToken: ct));
    }

    public async Task MarkMessagesReadAsync(Guid userId, int through, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await conn.ExecuteAsync(new CommandDefinition(
            "UPDATE identity.users SET messages_read_through = @through WHERE id = @userId AND messages_read_through < @through",
            new { userId, through }, cancellationToken: ct));
    }

    private const string SetDiscoverable = "UPDATE identity.users SET discoverable = @discoverable WHERE id = @userId AND NOT is_guest";

    public async Task SetDiscoverableAsync(Guid userId, bool discoverable, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await conn.ExecuteAsync(new CommandDefinition(SetDiscoverable, new { userId, discoverable }, cancellationToken: ct));
    }

    // The title match is the soft key (#1875, TitleKey, reading.books.title_key): case, dashes, quotes, spaces and the
    // subtitle after ":" do not count. Title only: Open Library and the book files write authors in different ways.
    // ponytail: two volumes of one title match as one book; the card says "similar" when the full titles differ. A friend
    // follows the switch "Show me on book cards" as any other reader (owner, 2026-12-30). The place in the book shows
    // only for a book the two share, a live grant either way (as companions; the latest of several copies). A stranger's fraction is never read. Friends first, then the readers who touched their copy most lately: with more
    // than 50, the active ones show.
    private static readonly string Readers = $"""
        WITH candidates AS (
            -- The title shown is the copy an ask would name (the Insert's order): an own copy, the card's exact title, the latest.
            SELECT b.user_id, max(b.updated_at) AS touched,
                (array_agg(b.title ORDER BY ({LibraryRepository.NotGranted}) DESC, lower(btrim(b.title)) = lower(btrim(@title)) DESC, b.updated_at DESC))[1] AS title
            FROM reading.books b
            WHERE b.removed_at IS NULL AND b.user_id <> @userId AND b.title_key = @titleKey
            GROUP BY b.user_id),
        readers AS (
            SELECT u.id, u.name, u.picture, c.touched, c.title,
                {AreFriendsSql("u.id", "@userId")} AS is_friend
            FROM candidates c JOIN identity.users u ON u.id = c.user_id AND NOT u.is_guest AND u.discoverable
            WHERE NOT {BlockedSql("u.id", "@userId")})
        SELECT r.id AS user_id, r.name, r.picture AS avatar_url, r.is_friend, r.title AS book_title,
            EXISTS (SELECT FROM social.friend_requests q WHERE q.from_user_id = @userId AND q.to_user_id = r.id AND q.status = 'pending') AS requested,
            p.fraction,
            -- "Ask to read" (#1801): a friend who owns the book (not a granted copy, which cannot be shared on), and whose
            -- copy the caller does not read yet (a live grant of that title from them).
            r.is_friend
              AND EXISTS (SELECT FROM reading.books o WHERE o.user_id = r.id AND o.removed_at IS NULL
                  AND o.origin->>'kind' IS DISTINCT FROM 'grant' AND o.title_key = @titleKey)
              AND NOT EXISTS (SELECT FROM reading.books g WHERE g.user_id = @userId AND g.removed_at IS NULL
                  AND g.origin->>'kind' = 'grant' AND g.origin->>'ownerUserId' = r.id::text AND g.title_key = @titleKey)
              -- One ask at a time per pair (the pending index): none while a request of the two waits, either way.
              AND NOT EXISTS (SELECT FROM social.friend_requests q WHERE q.status = 'pending'
                  AND least(q.from_user_id, q.to_user_id) = least(r.id, @userId) AND greatest(q.from_user_id, q.to_user_id) = greatest(r.id, @userId)) AS can_ask
        FROM readers r
        LEFT JOIN LATERAL (
            SELECT rs.book_fraction AS fraction FROM reading.books b JOIN reading.reading_state rs ON rs.user_id = b.user_id AND rs.book_id = b.id
            WHERE r.is_friend AND b.user_id = r.id AND b.removed_at IS NULL AND b.title_key = @titleKey
              AND ((b.origin->>'kind' = 'grant' AND b.origin->>'ownerUserId' = @userId::text)
                OR EXISTS (SELECT FROM reading.books g WHERE g.user_id = @userId AND g.removed_at IS NULL AND g.origin->>'kind' = 'grant'
                    AND g.origin->>'ownerUserId' = r.id::text AND g.origin->>'ownerBookId' = b.id::text))
            ORDER BY rs.updated_at DESC LIMIT 1) p ON true
        ORDER BY r.is_friend DESC, r.touched DESC, r.id
        LIMIT 50
        """;

    public async Task<IReadOnlyList<FriendAccount>> ReadersAsync(Guid userId, string title, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return (await conn.QueryAsync<FriendAccount>(new CommandDefinition(Readers, new { userId, title, titleKey = TitleKey.Of(title) }, cancellationToken: ct))).AsList();
    }

    // The Readers rule for many titles at once: one pass over books joins the titles, then each title gets its row
    // (zeros too), in the order of the array.
    private static readonly string Counts = $"""
        WITH works AS (
            SELECT ord, key FROM unnest(@keys::text[]) WITH ORDINALITY AS t(key, ord)),
        matches AS (
            SELECT DISTINCT w.ord, b.user_id FROM works w
            JOIN reading.books b ON b.removed_at IS NULL AND b.user_id <> @userId AND b.title_key = w.key),
        readers AS (
            SELECT m.ord, {AreFriendsSql("u.id", "@userId")} AS is_friend
            FROM matches m JOIN identity.users u ON u.id = m.user_id AND NOT u.is_guest AND u.discoverable
            WHERE NOT {BlockedSql("u.id", "@userId")})
        SELECT count(r.ord)::int AS readers,
            count(r.ord) FILTER (WHERE r.is_friend)::int AS friends
        FROM works w LEFT JOIN readers r ON r.ord = w.ord
        GROUP BY w.ord
        ORDER BY w.ord
        """;

    public async Task<IReadOnlyList<ReaderCount>> ReaderCountsAsync(Guid userId, IReadOnlyList<string> titles, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return (await conn.QueryAsync<ReaderCount>(new CommandDefinition(Counts, new { userId, keys = titles.Select(TitleKey.Of).ToArray() }, cancellationToken: ct))).AsList();
    }

    // Only to a discoverable account, one with a public book (ADR-041) or one whose invite link the sender holds
    // (ADR-036), from an account. The client's book title is not stored as sent (it goes into
    // the receiver's Telegram): only the receiver's own live book of that title, cut to 200 characters. ON CONFLICT
    // DO NOTHING: the id is taken, or the pair has a pending request (ix_friend_requests_pair_pending). Between
    // friends (#1801) only an explicit "Ask to read" for a book the receiver has (not a granted one); a
    // hidden friend gets none, so an ask never tells what they have. Its accept shares the book and is stored as cancelled
    // (one accepted row per pair). One ask at a time per pair (the pending index). RequestAsync then reads which one it was.
    private static readonly string Insert = $"""
        INSERT INTO social.friend_requests (id, from_user_id, to_user_id, ol_work_key, book_title)
        SELECT @Id, @FromUserId, t.id, @WorkKey,
            (SELECT left(btrim(b.title), 200) FROM reading.books b
             -- Only of a reader who shows their titles: a request through a public profile (ADR-041) tells and shares no book.
             WHERE t.discoverable AND b.user_id = t.id AND b.removed_at IS NULL AND b.title_key = @BookTitleKey
             -- An own copy first (the accept shares only that), then the exact title asked for (one of two volumes).
             ORDER BY ({LibraryRepository.NotGranted}) DESC, lower(btrim(b.title)) = lower(btrim(@BookTitle::text)) DESC, b.updated_at DESC LIMIT 1)
        FROM identity.users t JOIN identity.users f ON f.id = @FromUserId AND NOT f.is_guest
        WHERE t.id = @ToUserId AND NOT t.is_guest AND t.id <> @FromUserId
          -- A block, either way: the answer is the one of a hidden reader, so it tells nobody of the block.
          AND NOT {BlockedSql("@FromUserId", "@ToUserId")}
          AND (NOT {AreFriends} AND (t.discoverable OR EXISTS (SELECT FROM reading.books p
                    WHERE p.user_id = t.id AND p.published_at IS NOT NULL AND p.removed_at IS NULL)
                    OR t.invite_code = @InviteCode OR @ToFounder)
               OR @Ask AND t.discoverable AND EXISTS (SELECT FROM reading.books b WHERE b.user_id = t.id AND b.removed_at IS NULL AND {LibraryRepository.NotGranted}
                            AND b.title_key = @BookTitleKey))
        ON CONFLICT DO NOTHING
        RETURNING {RequestColumns}
        """;

    // What is there already, first match wins: the row of this id; the pending request of the pair (either way); the
    // sender's request the receiver declined in the last 30 days (no asking again and again). And if they are friends.
    private static readonly string Existing = $"""
        SELECT {RequestColumns}, 0 AS rank FROM social.friend_requests WHERE id = @Id
        UNION ALL
        SELECT {RequestColumns}, 1 FROM social.friend_requests WHERE status = 'pending' AND {SamePair}
        UNION ALL
        SELECT {RequestColumns}, 2 FROM social.friend_requests
        WHERE status = 'cancelled' AND from_user_id = @FromUserId AND to_user_id = @ToUserId AND decided_at > now() - interval '30 days'
          -- Not between friends: an accepted ask is stored as cancelled too (the 10 asks per day limit holds them).
          AND NOT {AreFriends}
        ORDER BY rank, created_at DESC LIMIT 1;
        SELECT {AreFriends};
        """;

    public async Task<(RequestOutcome Outcome, FriendRequest? Request)> RequestAsync(FriendRequest request, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        if (await ExistingAsync(afterInsert: false) is { } before) return before;
        var insert = new DynamicParameters(request);
        insert.Add("BookTitleKey", request.BookTitle is null ? null : TitleKey.Of(request.BookTitle));
        if (await conn.QuerySingleOrDefaultAsync<FriendRequest>(new CommandDefinition(Insert, insert, cancellationToken: ct)) is { } created)
            return (RequestOutcome.Created, created);
        return await ExistingAsync(afterInsert: true) ?? (RequestOutcome.NotFound, null);

        async Task<(RequestOutcome, FriendRequest?)?> ExistingAsync(bool afterInsert)
        {
            FriendRequest? row;
            bool friends;
            await using (var grid = await conn.QueryMultipleAsync(new CommandDefinition(Existing, request, cancellationToken: ct)))
            {
                row = await grid.ReadFirstOrDefaultAsync<FriendRequest>();
                friends = await grid.ReadSingleAsync<bool>();
            }
            if (row is not null && row.Id == request.Id)
                return row.FromUserId == request.FromUserId && row.ToUserId == request.ToUserId
                    ? (RequestOutcome.Existing, row)
                    : (RequestOutcome.IdConflict, null);
            // Between friends, only "Ask to read" (#1801): an explicit ask for a book the friend has. Any other (a stale
            // "Add friend"), one the insert refused (no such book), or one while another request of the two waits (the
            // friend's, or the caller's ask for another book: one at a time) answers as before: already friends.
            if (friends && (!request.Ask || request.BookTitle is null || (afterInsert && row is null)
                            || row is { Status: FriendRequest.Pending } && (row.FromUserId != request.FromUserId
                                || row.BookTitle is null || TitleKey.Of(row.BookTitle) != TitleKey.Of(Cut(request.BookTitle)))))
                return (RequestOutcome.AlreadyFriends, null);
            if (row is null) return null;
            // Both want it: the receiver's own pending request to the sender is accepted. Not between friends: an ask
            // for a book must not give away the asker's own book.
            if (!friends && row.Status == FriendRequest.Pending && row.FromUserId == request.ToUserId)
                return (RequestOutcome.Existing, await DecideAsync(conn, request.FromUserId, row.Id, friends: true, ct) ?? row);
            return (RequestOutcome.Existing, row);
        }
    }

    // Every request of the pair, not only the accepted one: an ask that waits must not make them friends again, and an
    // accepted ask (stored as cancelled) must not start the 30-day pause. Only between friends: a reader cannot delete
    // a decline this way.
    private static readonly string EndFriendship = $"DELETE FROM social.friend_requests WHERE {SamePair} AND {AreFriends}";

    private static readonly string RevokeBetween = BookGrantRepository.Revoke("""
        (b.user_id = @ToUserId AND b.origin->>'ownerUserId' = @FromUserId::text)
        OR (b.user_id = @FromUserId AND b.origin->>'ownerUserId' = @ToUserId::text)
        """);

    // The order matters: the delete waits for a grant in progress (GrantAsync locks the accepted request), so the
    // revoke after it sees that grant.
    public async Task RemoveAsync(Guid userId, Guid friendUserId, CancellationToken ct)
    {
        var pair = new { FromUserId = userId, ToUserId = friendUserId };
        await using var tx = await dataSource.BeginAsync(ct);
        await tx.Connection.ExecuteAsync(new CommandDefinition(EndFriendship, pair, tx.Transaction, cancellationToken: ct));
        await tx.Connection.ExecuteAsync(new CommandDefinition(RevokeBetween, pair, tx.Transaction, cancellationToken: ct));
        await tx.CommitAsync(ct);
    }

    private const string Block = """
        INSERT INTO social.blocks (blocker_user_id, blocked_user_id)
        SELECT @FromUserId, id FROM identity.users WHERE id = @ToUserId AND NOT is_guest AND id <> @FromUserId
        ON CONFLICT DO NOTHING
        """;

    // With no "are friends" check, unlike EndFriendship: a request that waits, or one accepted a moment ago, goes too.
    private const string EndRequests = $"DELETE FROM social.friend_requests WHERE {SamePair} AND status <> 'cancelled'";

    // The block comes first, then the same order as RemoveAsync. A request written at the same moment as the block can
    // stay: List does not show it, and Decide refuses it.
    public async Task BlockAsync(Guid userId, Guid otherUserId, CancellationToken ct)
    {
        var pair = new { FromUserId = userId, ToUserId = otherUserId };
        await using var tx = await dataSource.BeginAsync(ct);
        foreach (var sql in new[] { Block, EndFriendship, EndRequests, RevokeBetween })
            await tx.Connection.ExecuteAsync(new CommandDefinition(sql, pair, tx.Transaction, cancellationToken: ct));
        await tx.CommitAsync(ct);
    }

    public async Task UnblockAsync(Guid userId, Guid otherUserId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await conn.ExecuteAsync(new CommandDefinition(
            "DELETE FROM social.blocks WHERE blocker_user_id = @userId AND blocked_user_id = @otherUserId", new { userId, otherUserId }, cancellationToken: ct));
    }

    /// <summary>The stored title is cut to 200 characters (Insert): a key compared with it is cut the same way.</summary>
    private static string Cut(string title) { var t = title.Trim(); return t.Length > 200 ? t[..200] : t; }

    // One statement: the pending request is decided; an accepted request is the friendship. If the pair is friends
    // already (a request made in a race with an accept), the request is stored as cancelled: one accepted row per pair
    // (ix_friend_requests_pair_accepted). The answer still says accepted, because the two are friends (Telegram says
    // "You are friends now", the app shows a friend). A request decided before answers as it is (a second tap in the app or in
    // Telegram). The second SELECT reads the snapshot from before the UPDATE, so it never returns the row the first
    // one decided.
    private static readonly string Decide = $"""
        WITH decided AS (
            UPDATE social.friend_requests r
            SET status = CASE WHEN @status = 'accepted' AND {AreFriendsSql("r.from_user_id", "r.to_user_id")} THEN 'cancelled' ELSE @status END,
                decided_at = now()
            WHERE r.id = @id AND r.to_user_id = @userId AND r.status = 'pending' AND NOT {BlockedSql("r.from_user_id", "r.to_user_id")}
            RETURNING {RequestColumns})
        SELECT d.id, d.from_user_id, d.to_user_id, d.work_key, d.book_title, CAST(@status AS varchar) AS status, d.created_at, u.name AS from_name,
               true AS decided_now, d.status = 'cancelled' AND @status = 'accepted' AS were_friends
        FROM decided d JOIN identity.users u ON u.id = d.from_user_id
        UNION ALL
        SELECT r.id, r.from_user_id, r.to_user_id, r.ol_work_key, r.book_title, r.status, r.created_at, u.name, false, false
        FROM social.friend_requests r JOIN identity.users u ON u.id = r.from_user_id
        WHERE r.id = @id AND r.to_user_id = @userId AND r.status <> 'pending'
        """;

    public async Task<FriendRequest?> DecideAsync(Guid userId, Guid id, bool friends, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await DecideAsync(conn, userId, id, friends, ct);
    }

    private static Task<FriendRequest?> DecideAsync(Npgsql.NpgsqlConnection conn, Guid userId, Guid id, bool friends, CancellationToken ct) =>
        conn.QueryFirstOrDefaultAsync<FriendRequest>(new CommandDefinition(Decide,
            new { userId, id, status = friends ? FriendRequest.Accepted : FriendRequest.Cancelled }, cancellationToken: ct));
}

using Application.Friends;
using Dapper;

namespace Infrastructure.Persistence.Repositories;

/// <summary>Dapper implementation of <see cref="IFriendRepository"/>: <c>friend_requests</c>, <c>friendships</c>, <c>users.discoverable</c>.</summary>
public sealed class FriendRepository(AppDataSource dataSource) : IFriendRepository
{
    // A pair is keyed (least, greatest): friendships stores it so, and the one-pending index reads it so.
    private const string SamePair = "least(from_user_id, to_user_id) = least(@FromUserId, @ToUserId) AND greatest(from_user_id, to_user_id) = greatest(@FromUserId, @ToUserId)";

    private const string AreFriends = "EXISTS (SELECT FROM friendships WHERE user_a = least(@FromUserId, @ToUserId) AND user_b = greatest(@FromUserId, @ToUserId))";

    private const string RequestColumns = "id, from_user_id, to_user_id, ol_work_key AS work_key, book_title, status, created_at";

    private const string List = """
        SELECT discoverable FROM users WHERE id = @userId;
        SELECT u.id AS user_id, u.name, u.picture AS avatar_url, true AS is_friend
        FROM friendships f JOIN users u ON u.id = CASE WHEN f.user_a = @userId THEN f.user_b ELSE f.user_a END
        WHERE f.user_a = @userId OR f.user_b = @userId
        ORDER BY u.name NULLS LAST, u.id;
        SELECT r.id, r.from_user_id, r.to_user_id, r.book_title, r.status, r.created_at, u.name AS from_name, u.picture AS from_avatar_url
        FROM friend_requests r JOIN users u ON u.id = r.from_user_id
        WHERE r.to_user_id = @userId AND r.status = 'pending'
        ORDER BY r.created_at DESC, r.id;
        SELECT id, from_user_id, to_user_id, status, created_at FROM friend_requests
        WHERE from_user_id = @userId AND status = 'pending'
        ORDER BY created_at DESC, id;
        """;

    public async Task<FriendsOverview> ListAsync(Guid userId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var grid = await conn.QueryMultipleAsync(new CommandDefinition(List, new { userId }, cancellationToken: ct));
        var discoverable = await grid.ReadSingleOrDefaultAsync<bool>();
        var friends = (await grid.ReadAsync<FriendAccount>()).AsList();
        var incoming = (await grid.ReadAsync<FriendRequest>()).AsList();
        var outgoing = (await grid.ReadAsync<FriendRequest>()).AsList();
        return new FriendsOverview(discoverable, friends, incoming, outgoing);
    }

    private const string SetDiscoverable = "UPDATE users SET discoverable = @discoverable WHERE id = @userId AND NOT is_guest";

    public async Task SetDiscoverableAsync(Guid userId, bool discoverable, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await conn.ExecuteAsync(new CommandDefinition(SetDiscoverable, new { userId, discoverable }, cancellationToken: ct));
    }

    // ponytail: the title match scans each discoverable reader's books at request time (no catalog link, no index on
    // the title). Title only: Open Library and the book files write authors in different ways. Another spelling of
    // the title does not match; a link table filled by a worker is the upgrade.
    private const string Readers = """
        SELECT u.id AS user_id, u.name, u.picture AS avatar_url,
            EXISTS (SELECT FROM friendships f WHERE f.user_a = least(u.id, @userId) AND f.user_b = greatest(u.id, @userId)) AS is_friend,
            EXISTS (SELECT FROM friend_requests r WHERE r.from_user_id = @userId AND r.to_user_id = u.id AND r.status = 'pending') AS requested
        FROM users u
        WHERE u.discoverable AND NOT u.is_guest AND u.id <> @userId
          AND EXISTS (SELECT FROM books b WHERE b.user_id = u.id AND b.removed_at IS NULL AND lower(btrim(b.title)) = lower(@title))
        ORDER BY u.name NULLS LAST, u.id
        LIMIT 50
        """;

    public async Task<IReadOnlyList<FriendAccount>> ReadersAsync(Guid userId, string title, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return (await conn.QueryAsync<FriendAccount>(new CommandDefinition(Readers, new { userId, title }, cancellationToken: ct))).AsList();
    }

    // Only to a discoverable account, from an account. The client's book title is not stored as sent (it goes into
    // the receiver's Telegram): only the receiver's own live book of that title, cut to 200 characters. ON CONFLICT
    // DO NOTHING: the id is taken, or the pair has a pending request (ix_friend_requests_pair_pending).
    // RequestAsync then reads which one it was.
    private const string Insert = $"""
        INSERT INTO friend_requests (id, from_user_id, to_user_id, ol_work_key, book_title)
        SELECT @Id, @FromUserId, t.id, @WorkKey,
            (SELECT left(btrim(b.title), 200) FROM books b
             WHERE b.user_id = t.id AND b.removed_at IS NULL AND lower(btrim(b.title)) = lower(btrim(@BookTitle::text)) LIMIT 1)
        FROM users t JOIN users f ON f.id = @FromUserId AND NOT f.is_guest
        WHERE t.id = @ToUserId AND t.discoverable AND NOT t.is_guest AND t.id <> @FromUserId
        ON CONFLICT DO NOTHING
        RETURNING {RequestColumns}
        """;

    // What is there already, first match wins: the row of this id; the pending request of the pair (either way); the
    // sender's request the receiver declined in the last 30 days (no asking again and again). And if they are friends.
    private const string Existing = $"""
        SELECT {RequestColumns}, 0 AS rank FROM friend_requests WHERE id = @Id
        UNION ALL
        SELECT {RequestColumns}, 1 FROM friend_requests WHERE status = 'pending' AND {SamePair}
        UNION ALL
        SELECT {RequestColumns}, 2 FROM friend_requests
        WHERE status = 'cancelled' AND from_user_id = @FromUserId AND to_user_id = @ToUserId AND decided_at > now() - interval '30 days'
        ORDER BY rank, created_at DESC LIMIT 1;
        SELECT {AreFriends};
        """;

    public async Task<(RequestOutcome Outcome, FriendRequest? Request)> RequestAsync(FriendRequest request, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        if (await ExistingAsync() is { } before) return before;
        if (await conn.QuerySingleOrDefaultAsync<FriendRequest>(new CommandDefinition(Insert, request, cancellationToken: ct)) is { } created)
            return (RequestOutcome.Created, created);
        return await ExistingAsync() ?? (RequestOutcome.NotFound, null);

        async Task<(RequestOutcome, FriendRequest?)?> ExistingAsync()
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
            if (friends) return (RequestOutcome.AlreadyFriends, null);
            if (row is null) return null;
            // Both want it: the receiver's own pending request to the sender is accepted.
            if (row.Status == FriendRequest.Pending && row.FromUserId == request.ToUserId)
                return (RequestOutcome.Existing, await DecideAsync(conn, request.FromUserId, row.Id, friends: true, ct) ?? row);
            return (RequestOutcome.Existing, row);
        }
    }

    // One statement: the pending request is decided, and an accept adds the pair to friendships. A request decided
    // before answers as it is (a second tap in the app or in Telegram). The second SELECT reads the snapshot from
    // before the UPDATE, so it never returns the row the first one decided.
    private const string Decide = $"""
        WITH decided AS (
            UPDATE friend_requests SET status = @status, decided_at = now()
            WHERE id = @id AND to_user_id = @userId AND status = 'pending'
            RETURNING {RequestColumns}),
        friended AS (
            INSERT INTO friendships (user_a, user_b)
            SELECT least(from_user_id, to_user_id), greatest(from_user_id, to_user_id) FROM decided WHERE status = 'accepted'
            ON CONFLICT DO NOTHING)
        SELECT d.*, u.name AS from_name FROM decided d JOIN users u ON u.id = d.from_user_id
        UNION ALL
        SELECT r.id, r.from_user_id, r.to_user_id, r.ol_work_key, r.book_title, r.status, r.created_at, u.name FROM friend_requests r JOIN users u ON u.id = r.from_user_id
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

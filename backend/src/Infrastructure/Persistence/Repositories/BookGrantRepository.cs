using Application.Friends;
using Dapper;

namespace Infrastructure.Persistence.Repositories;

/// <summary>
/// Dapper implementation of <see cref="IBookGrantRepository"/>: <c>book_grants</c>, and the grantee's books and
/// book_files rows a grant makes. The grantee's rows name the owner's stored bytes and cover; no file is copied.
/// </summary>
public sealed class BookGrantRepository(AppDataSource dataSource) : IBookGrantRepository
{
    /// <summary>
    /// Ends the live grants that <paramref name="where"/> selects (SQL over <c>book_grants</c>, a constant): each
    /// grantee's book is removed and stops naming the owner's bytes and cover, so no download and no byte delete
    /// of the grantee reaches them. One statement; run it in the transaction of the change that causes it.
    /// clock_timestamp(), not now(): the grantee's feed pages by updated_at, and now() is the start of a
    /// transaction that may commit after a reader's feed read already passed that time (as the merge does).
    /// </summary>
    internal static string Revoke(string where) => $"""
        WITH revoked AS (
            UPDATE book_grants SET revoked_at = now()
            WHERE revoked_at IS NULL AND ({where})
            RETURNING grantee_user_id, grantee_book_id
        ), unkeyed AS (
            UPDATE book_files f SET server_storage_key = NULL
            FROM revoked r
            WHERE f.user_id = r.grantee_user_id AND f.book_id = r.grantee_book_id AND f.server_storage_key IS NOT NULL
        )
        UPDATE books b SET removed_at = COALESCE(b.removed_at, clock_timestamp()), cover_key = NULL, cover_updated_at = NULL, updated_at = clock_timestamp()
        FROM revoked r
        WHERE b.user_id = r.grantee_user_id AND b.id = r.grantee_book_id
        """;

    private const string OwnLiveBook =
        $"EXISTS (SELECT FROM books b WHERE b.user_id = @userId AND b.id = @bookId AND b.removed_at IS NULL AND {LibraryRepository.NotGranted})";

    private const string IsFriend =
        "EXISTS (SELECT FROM friendships f WHERE f.user_a = least(@userId, u.id) AND f.user_b = greatest(@userId, u.id))";

    private const string CanRead =
        "EXISTS (SELECT FROM book_grants g WHERE g.owner_book_id = @bookId AND g.grantee_user_id = u.id AND g.revoked_at IS NULL)";

    private const string List = $"""
        SELECT {OwnLiveBook};
        SELECT u.id AS user_id, u.name, u.picture AS avatar_url, {CanRead} AS can_read
        FROM friendships f JOIN users u ON u.id = CASE WHEN f.user_a = @userId THEN f.user_b ELSE f.user_a END
        WHERE f.user_a = @userId OR f.user_b = @userId
        ORDER BY u.name NULLS LAST, u.id;
        """;

    public async Task<IReadOnlyList<GrantFriend>?> ListAsync(Guid userId, Guid bookId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var grid = await conn.QueryMultipleAsync(new CommandDefinition(List, new { userId, bookId }, cancellationToken: ct));
        if (!await grid.ReadSingleAsync<bool>()) return null;
        return (await grid.ReadAsync<GrantFriend>()).AsList();
    }

    // The book row lock serializes the grants of one book, so the limit holds under concurrent requests.
    private const string LockOwnBook = $"""
        SELECT b.id FROM books b
        WHERE b.user_id = @userId AND b.id = @bookId AND b.removed_at IS NULL AND {LibraryRepository.NotGranted}
        FOR UPDATE
        """;

    private const string SelectFriend = $"""
        SELECT u.id AS user_id, u.name, u.picture AS avatar_url, {CanRead} AS can_read
        FROM users u WHERE u.id = @friendUserId AND {IsFriend};
        {Stored};
        """;

    private const string Stored =
        "SELECT EXISTS (SELECT FROM book_files WHERE user_id = @userId AND book_id = @bookId AND is_current AND server_storage_key IS NOT NULL)";

    // The limit is in the insert: no row of src when the book has @limit live grants. The friend's book gets the
    // owner's metadata, cover and current file; its origin names the owner's book. The file row is locked FOR SHARE
    // with its key present: a "stop syncing" of the owner either waits for this commit (then the friend's row keeps
    // the bytes) or commits first (then src is empty, and the caller reads why). clock_timestamp(): see Revoke.
    private const string Insert = """
        WITH src AS (
            SELECT b.title, b.author, b.language, b.cover_key, b.cover_updated_at,
                   f.sha256, f.byte_size, f.original_name, f.format, f.page_count, f.toc, f.server_storage_key
            FROM books b JOIN book_files f ON f.user_id = b.user_id AND f.book_id = b.id AND f.is_current
            WHERE b.user_id = @userId AND b.id = @bookId AND f.server_storage_key IS NOT NULL
              AND (SELECT count(*) FROM book_grants WHERE owner_book_id = @bookId AND revoked_at IS NULL) < @limit
            FOR SHARE OF f
        ), nb AS (
            INSERT INTO books (id, user_id, title, author, language, cover_key, cover_updated_at, origin, created_at, updated_at)
            SELECT @granteeBookId, @friendUserId, title, author, language, cover_key, cover_updated_at,
                   jsonb_build_object('kind', 'grant', 'ownerUserId', @userId::text, 'ownerBookId', @bookId::text), clock_timestamp(), clock_timestamp()
            FROM src
            RETURNING id
        ), nf AS (
            INSERT INTO book_files (id, user_id, book_id, sha256, byte_size, original_name, format, page_count, toc, server_storage_key, is_current, created_at)
            SELECT @granteeFileId, @friendUserId, nb.id, src.sha256, src.byte_size, src.original_name, src.format, src.page_count, src.toc,
                   src.server_storage_key, true, now()
            FROM src, nb
        )
        INSERT INTO book_grants (id, owner_user_id, owner_book_id, grantee_user_id, grantee_book_id, granted_at)
        SELECT @grantId, @userId, @bookId, @friendUserId, nb.id, now() FROM nb
        """;

    public async Task<(GrantOutcome Outcome, GrantFriend? Friend)> GrantAsync(Guid userId, Guid bookId, Guid friendUserId, int limit, CancellationToken ct)
    {
        var args = new
        {
            userId,
            bookId,
            friendUserId,
            limit,
            granteeBookId = Guid.NewGuid(),
            granteeFileId = Guid.NewGuid(),
            grantId = Guid.NewGuid(),
        };
        await using var tx = await dataSource.BeginAsync(ct);
        var conn = tx.Connection;
        if (await conn.QuerySingleOrDefaultAsync<Guid?>(new CommandDefinition(LockOwnBook, args, tx.Transaction, cancellationToken: ct)) is null)
            return (GrantOutcome.NotFound, null);
        GrantFriend? friend;
        bool stored;
        await using (var grid = await conn.QueryMultipleAsync(new CommandDefinition(SelectFriend, args, tx.Transaction, cancellationToken: ct)))
        {
            friend = await grid.ReadSingleOrDefaultAsync<GrantFriend>();
            stored = await grid.ReadSingleAsync<bool>();
        }
        if (friend is null) return (GrantOutcome.NotFound, null);
        if (friend.CanRead) return (GrantOutcome.Existing, friend);
        // ponytail: a book whose bytes are not on the server cannot be shared; the friend reads the server's copy only.
        if (!stored) return (GrantOutcome.NoContent, null);
        if (await conn.ExecuteAsync(new CommandDefinition(Insert, args, tx.Transaction, cancellationToken: ct)) == 0)
            // The book lock holds the count, so an empty src is the limit or a "stop syncing" that just committed.
            return (await conn.ExecuteScalarAsync<bool>(new CommandDefinition(Stored, args, tx.Transaction, cancellationToken: ct))
                ? GrantOutcome.Limit : GrantOutcome.NoContent, null);
        await tx.CommitAsync(ct);
        return (GrantOutcome.Created, new GrantFriend { UserId = friend.UserId, Name = friend.Name, AvatarUrl = friend.AvatarUrl, CanRead = true });
    }

    private static readonly string RevokeOne = Revoke("owner_user_id = @userId AND owner_book_id = @bookId AND grantee_user_id = @friendUserId");

    public async Task RevokeAsync(Guid userId, Guid bookId, Guid friendUserId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await conn.ExecuteAsync(new CommandDefinition(RevokeOne, new { userId, bookId, friendUserId }, cancellationToken: ct));
    }

    // The owner sees the live grantees; a grantee sees only the owner (one friend never learns of the owner's other
    // friends). Each one's place is in their own copy.
    private const string Companions = """
        SELECT EXISTS (SELECT FROM books WHERE user_id = @userId AND id = @bookId);
        WITH members AS (
            SELECT owner_user_id AS user_id, owner_book_id AS book_id FROM book_grants
            WHERE grantee_user_id = @userId AND grantee_book_id = @bookId AND revoked_at IS NULL
            UNION ALL
            SELECT grantee_user_id, grantee_book_id FROM book_grants
            WHERE owner_user_id = @userId AND owner_book_id = @bookId AND revoked_at IS NULL
        )
        SELECT u.id AS user_id, u.name, u.picture AS avatar_url, rs.book_fraction AS fraction, rs.updated_at
        FROM members m JOIN users u ON u.id = m.user_id
        LEFT JOIN reading_state rs ON rs.user_id = m.user_id AND rs.book_id = m.book_id
        ORDER BY u.name NULLS LAST, u.id;
        """;

    public async Task<IReadOnlyList<Companion>?> CompanionsAsync(Guid userId, Guid bookId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var grid = await conn.QueryMultipleAsync(new CommandDefinition(Companions, new { userId, bookId }, cancellationToken: ct));
        if (!await grid.ReadSingleAsync<bool>()) return null;
        return (await grid.ReadAsync<Companion>()).AsList();
    }
}

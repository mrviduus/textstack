using Application.Friends;
using Dapper;

namespace Infrastructure.Persistence.Repositories;

/// <summary>
/// Dapper implementation of <see cref="IBookGrantRepository"/>: the grantee's books and book_files rows a grant
/// makes. The grantee's rows name the owner's stored bytes and cover; no file is copied. A grant is the grantee's
/// books row with <c>origin = {kind: grant, ownerUserId, ownerBookId}</c>; it is live while that row is not removed
/// (#1777: no book_grants table). Indexes: <c>ix_books_grant_owner_book_id</c> (every grant of a book) and the
/// unique <c>ix_books_grant_owner_book_id_user_id</c> (the live ones: one per book and friend).
/// </summary>
public sealed class BookGrantRepository(AppDataSource dataSource) : IBookGrantRepository
{
    /// <summary>
    /// Ends the grants that <paramref name="where"/> selects (SQL over the grantee's <c>books b</c>, a constant): each
    /// grantee's book is removed and stops naming the owner's bytes and cover, so no download and no byte delete
    /// of the grantee reaches them. A granted book that is removed already but still names a key (the grantee just
    /// removed it) is cleaned too; one with nothing left to clean is not touched again. One statement; run it in the
    /// transaction of the change that causes it. clock_timestamp(), not now(): the grantee's feed pages by
    /// updated_at, and now() is the start of a transaction that may commit after a reader's feed read already passed
    /// that time (as the merge does).
    /// </summary>
    internal static string Revoke(string where) => $"""
        WITH revoked AS (
            UPDATE reading.books b SET removed_at = COALESCE(b.removed_at, clock_timestamp()), cover_key = NULL, cover_updated_at = NULL, grant_mode = NULL, updated_at = clock_timestamp()
            WHERE b.origin->>'kind' = 'grant' AND ({where})
              AND (b.removed_at IS NULL OR b.cover_key IS NOT NULL OR b.grant_mode IS NOT NULL
                   OR EXISTS (SELECT FROM reading.book_files k WHERE k.user_id = b.user_id AND k.book_id = b.id AND k.server_storage_key IS NOT NULL))
            RETURNING b.user_id, b.id
        )
        UPDATE reading.book_files f SET server_storage_key = NULL
        FROM revoked r
        WHERE f.user_id = r.user_id AND f.book_id = r.id AND f.server_storage_key IS NOT NULL
        """;

    /// <summary>SQL: the grantee's book <c>b</c> is a grant of @bookId (an owner's book).</summary>
    internal const string GrantOfBook = "b.origin->>'kind' = 'grant' AND b.origin->>'ownerBookId' = @bookId::text";

    private const string OwnLiveBook =
        $"EXISTS (SELECT FROM reading.books b WHERE b.user_id = @userId AND b.id = @bookId AND b.removed_at IS NULL AND {LibraryRepository.NotGranted})";

    private static readonly string IsFriend = FriendRepository.AreFriendsSql("@userId", "u.id");

    // A live grant of the book to the friend u.
    private const string CanRead = $"EXISTS (SELECT FROM reading.books b WHERE {GrantOfBook} AND b.removed_at IS NULL AND b.user_id = u.id)";

    // The mode of that grant; null when there is none.
    private const string Mode = $"(SELECT COALESCE(b.grant_mode, '{GrantModes.Book}') FROM reading.books b WHERE {GrantOfBook} AND b.removed_at IS NULL AND b.user_id = u.id)";

    private const string List = $"""
        SELECT {OwnLiveBook};
        SELECT u.id AS user_id, u.name, u.picture AS avatar_url, {CanRead} AS can_read, {Mode} AS mode
        {FriendRepository.FromFriendsOfUser}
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
        SELECT b.id FROM reading.books b
        WHERE b.user_id = @userId AND b.id = @bookId AND b.removed_at IS NULL AND {LibraryRepository.NotGranted}
        FOR UPDATE
        """;

    // The friendship stays until this commit: FriendRepository.RemoveAsync deletes this row first, then ends the grants
    // it sees. A removal that commits first leaves no row here, and SelectFriend then finds no friend.
    private const string LockFriendship = """
        SELECT 1 FROM social.friend_requests
        WHERE status = 'accepted' AND least(from_user_id, to_user_id) = least(@userId, @friendUserId)
          AND greatest(from_user_id, to_user_id) = greatest(@userId, @friendUserId)
        FOR KEY SHARE
        """;

    private static readonly string SelectFriend = $"""
        SELECT u.id AS user_id, u.name, u.picture AS avatar_url, {CanRead} AS can_read, {Mode} AS mode
        FROM identity.users u WHERE u.id = @friendUserId AND {IsFriend};
        {Stored};
        """;

    private const string Stored =
        "SELECT EXISTS (SELECT FROM reading.book_files WHERE user_id = @userId AND book_id = @bookId AND is_current AND server_storage_key IS NOT NULL)";

    // The limit is in the insert: no row of src when the book has @limit live grantee books (the count's own b is
    // the grantee's). The friend's book gets the owner's metadata, cover and current file; its origin names the
    // owner's book. The file row is locked FOR SHARE with its key present: a write that clears the key either waits
    // for this commit (then the friend's row keeps the bytes) or commits first (then src is empty, and the caller
    // reads why). clock_timestamp(): see Revoke.
    private const string Source = $"""
        src AS (
            SELECT b.title, b.author, b.language, b.cover_key, b.cover_updated_at,
                   f.sha256, f.byte_size, f.original_name, f.format, f.page_count, f.toc, f.server_storage_key
            FROM reading.books b JOIN reading.book_files f ON f.user_id = b.user_id AND f.book_id = b.id AND f.is_current
            WHERE b.user_id = @userId AND b.id = @bookId AND f.server_storage_key IS NOT NULL
              AND (SELECT count(*) FROM reading.books b WHERE {GrantOfBook} AND b.removed_at IS NULL) < @limit
            FOR SHARE OF f
        )
        """;

    // The friend's feed does not carry the mode, so updated_at stays.
    private const string SetMode =
        $"UPDATE reading.books b SET grant_mode = @mode WHERE b.user_id = @friendUserId AND {GrantOfBook} AND b.removed_at IS NULL";

    private const string Insert = $"""
        WITH {Source}, nb AS (
            INSERT INTO reading.books (id, user_id, title, author, language, cover_key, cover_updated_at, origin, grant_mode, created_at, updated_at)
            SELECT @granteeBookId, @friendUserId, title, author, language, cover_key, cover_updated_at,
                   jsonb_build_object('kind', 'grant', 'ownerUserId', @userId::text, 'ownerBookId', @bookId::text), @newMode, clock_timestamp(), clock_timestamp()
            FROM src
            RETURNING id
        )
        INSERT INTO reading.book_files (id, user_id, book_id, sha256, byte_size, original_name, format, page_count, toc, server_storage_key, is_current, created_at)
        SELECT @granteeFileId, @friendUserId, nb.id, src.sha256, src.byte_size, src.original_name, src.format, src.page_count, src.toc,
               src.server_storage_key, true, now()
        FROM src, nb
        """;

    // A second grant brings the friend's old copy back (owner decision 2026-12-30): their place, highlights and notes
    // hang on that row. Only with the same file: the places in a text fit no other. The friend's own title and other
    // metadata stay. The place and the highlights get a new updated_at, and no new revision: a device that has them
    // changes nothing, and one that dropped them, or that skipped them while the book was removed, reads them again.
    private const string Restore = $"""
        WITH {Source}, old AS (
            SELECT b.id AS book_id, k.id AS file_id
            FROM src JOIN reading.books b ON b.user_id = @friendUserId AND {GrantOfBook} AND b.removed_at IS NOT NULL
            JOIN reading.book_files k ON k.user_id = b.user_id AND k.book_id = b.id AND k.is_current AND k.sha256 = src.sha256
            ORDER BY b.updated_at DESC, b.id LIMIT 1
        ), book AS (
            UPDATE reading.books b SET removed_at = NULL, cover_key = src.cover_key, cover_updated_at = src.cover_updated_at, grant_mode = @newMode, updated_at = clock_timestamp()
            FROM src, old WHERE b.user_id = @friendUserId AND b.id = old.book_id
        ), place AS (
            UPDATE reading.reading_state s SET updated_at = clock_timestamp()
            FROM old WHERE s.user_id = @friendUserId AND s.book_id = old.book_id
        ), marks AS (
            UPDATE reading.annotations a SET updated_at = clock_timestamp()
            FROM old WHERE a.user_id = @friendUserId AND a.book_id = old.book_id AND a.deleted_at IS NULL
        )
        UPDATE reading.book_files f SET server_storage_key = src.server_storage_key, toc = COALESCE(f.toc, src.toc)
        FROM src, old WHERE f.user_id = @friendUserId AND f.book_id = old.book_id AND f.id = old.file_id
        """;

    // The book a friend request names (#1798): the request stores the receiver's own title, cut to 200 characters,
    // matched as the readers are. A copy whose bytes are on the server first: only that one can be shared.
    private const string OwnBookByTitle = $"""
        SELECT b.id FROM reading.books b
        LEFT JOIN reading.book_files f ON f.user_id = b.user_id AND f.book_id = b.id AND f.is_current
        WHERE b.user_id = @userId AND b.removed_at IS NULL AND {LibraryRepository.NotGranted}
          AND lower(left(btrim(b.title), 200)) = lower(btrim(@title))
        ORDER BY (f.server_storage_key IS NULL), b.created_at, b.id
        LIMIT 1
        """;

    public async Task<Guid?> OwnBookByTitleAsync(Guid userId, string title, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.QuerySingleOrDefaultAsync<Guid?>(new CommandDefinition(OwnBookByTitle, new { userId, title }, cancellationToken: ct));
    }

    public async Task<(GrantOutcome Outcome, GrantFriend? Friend)> GrantAsync(Guid userId, Guid bookId, Guid friendUserId, string? mode, int limit, CancellationToken ct)
    {
        var args = new
        {
            userId,
            bookId,
            friendUserId,
            limit,
            mode,
            newMode = mode ?? GrantModes.Book,
            granteeBookId = Guid.NewGuid(),
            granteeFileId = Guid.NewGuid(),
        };
        await using var tx = await dataSource.BeginAsync(ct);
        var conn = tx.Connection;
        if (await conn.QuerySingleOrDefaultAsync<Guid?>(new CommandDefinition(LockOwnBook, args, tx.Transaction, cancellationToken: ct)) is null)
            return (GrantOutcome.NotFound, null);
        await conn.ExecuteAsync(new CommandDefinition(LockFriendship, args, tx.Transaction, cancellationToken: ct));
        GrantFriend? friend;
        bool stored;
        await using (var grid = await conn.QueryMultipleAsync(new CommandDefinition(SelectFriend, args, tx.Transaction, cancellationToken: ct)))
        {
            friend = await grid.ReadSingleOrDefaultAsync<GrantFriend>();
            stored = await grid.ReadSingleAsync<bool>();
        }
        if (friend is null) return (GrantOutcome.NotFound, null);
        if (friend.CanRead)
        {
            if (mode is null || mode == friend.Mode) return (GrantOutcome.Existing, friend);
            // No row: a revoke ended the grant after the read above. This call is the later one, so it grants again.
            if (await conn.ExecuteAsync(new CommandDefinition(SetMode, args, tx.Transaction, cancellationToken: ct)) > 0)
            {
                await tx.CommitAsync(ct);
                return (GrantOutcome.Existing, new GrantFriend { UserId = friend.UserId, Name = friend.Name, AvatarUrl = friend.AvatarUrl, CanRead = true, Mode = mode });
            }
        }
        // ponytail: a book whose bytes are not on the server cannot be shared; the friend reads the server's copy only.
        if (!stored) return (GrantOutcome.NoContent, null);
        if (await conn.ExecuteAsync(new CommandDefinition(Restore, args, tx.Transaction, cancellationToken: ct)) == 0
            && await conn.ExecuteAsync(new CommandDefinition(Insert, args, tx.Transaction, cancellationToken: ct)) == 0)
            // The book lock holds the count, so an empty src is the limit or a cleared key that just committed.
            return (await conn.ExecuteScalarAsync<bool>(new CommandDefinition(Stored, args, tx.Transaction, cancellationToken: ct))
                ? GrantOutcome.Limit : GrantOutcome.NoContent, null);
        await tx.CommitAsync(ct);
        return (GrantOutcome.Created, new GrantFriend { UserId = friend.UserId, Name = friend.Name, AvatarUrl = friend.AvatarUrl, CanRead = true, Mode = args.newMode });
    }

    private static readonly string RevokeOne = Revoke($"{GrantOfBook} AND b.origin->>'ownerUserId' = @userId::text AND b.user_id = @friendUserId");

    public async Task RevokeAsync(Guid userId, Guid bookId, Guid friendUserId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await conn.ExecuteAsync(new CommandDefinition(RevokeOne, new { userId, bookId, friendUserId }, cancellationToken: ct));
    }

    // The owner sees the live grantees; a grantee sees only the owner (one friend never learns of the owner's other
    // friends). Each one's place is in their own copy.
    private const string Companions = $"""
        SELECT EXISTS (SELECT FROM reading.books WHERE user_id = @userId AND id = @bookId);
        WITH members AS (
            SELECT CAST(b.origin->>'ownerUserId' AS uuid) AS user_id, CAST(b.origin->>'ownerBookId' AS uuid) AS book_id FROM reading.books b
            WHERE b.user_id = @userId AND b.id = @bookId AND b.origin->>'kind' = 'grant' AND b.removed_at IS NULL
            UNION ALL
            SELECT b.user_id, b.id FROM reading.books b
            WHERE {GrantOfBook} AND b.removed_at IS NULL AND b.origin->>'ownerUserId' = @userId::text
        )
        SELECT u.id AS user_id, u.name, u.picture AS avatar_url, rs.book_fraction AS fraction
        FROM members m JOIN identity.users u ON u.id = m.user_id
        LEFT JOIN reading.reading_state rs ON rs.user_id = m.user_id AND rs.book_id = m.book_id
        ORDER BY u.name NULLS LAST, u.id;
        """;

    public async Task<IReadOnlyList<Companion>?> CompanionsAsync(Guid userId, Guid bookId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var grid = await conn.QueryMultipleAsync(new CommandDefinition(Companions, new { userId, bookId }, cancellationToken: ct));
        if (!await grid.ReadSingleAsync<bool>()) return null;
        return (await grid.ReadAsync<Companion>()).AsList();
    }

    // The access check of "Read together" (ADR-036): the owner and the owner's book, only when @bookId is the caller's
    // live grant in the mode 'together', the owner's book is live and their own, and the two are still friends. Every
    // read below joins it, so no row of the owner comes without it.
    private static readonly string Opened = $"""
        (SELECT o.user_id, o.id AS book_id
         FROM reading.books b
         JOIN reading.books o ON o.user_id = CAST(b.origin->>'ownerUserId' AS uuid) AND o.id = CAST(b.origin->>'ownerBookId' AS uuid)
         WHERE b.user_id = @userId AND b.id = @bookId AND b.origin->>'kind' = 'grant' AND b.removed_at IS NULL
           AND b.grant_mode = '{GrantModes.Together}'
           AND o.removed_at IS NULL AND o.origin->>'kind' IS DISTINCT FROM 'grant'
           AND {FriendRepository.AreFriendsSql("@userId", "o.user_id")}) m
        """;

    // Named columns only: no schedule, revision, file id or question to the assistant; of a highlight's locator only the EPUB place. A bookmark is
    // an annotation with the color 'bookmark' (BOOKMARK_COLOR of the reading screen), and it stays private.
    private static readonly string Materials = $"""
        SELECT EXISTS (SELECT FROM {Opened});
        SELECT a.id, a.selected_text, a.note_text, a.color, CASE WHEN a.locator->>'scheme' = 'epub-cfi' THEN a.locator->>'value' END AS cfi, a.created_at
        FROM {Opened} JOIN reading.annotations a ON a.user_id = m.user_id AND a.book_id = m.book_id
        WHERE a.deleted_at IS NULL AND a.color <> 'bookmark'
        ORDER BY a.created_at, a.id;
        SELECT i.id, i.chapter_slug AS chapter_key, i.text, i.source, i.created_at
        FROM {Opened} JOIN assistant.book_insight i ON i.user_id = m.user_id AND i.book_id = m.book_id
        ORDER BY i.created_at, i.id;
        SELECT c.id, c.chapter_key, c.question, c.answer, c.created_at
        FROM {Opened} JOIN words.question_cards c ON c.user_id = m.user_id AND c.book_id = m.book_id
        ORDER BY c.created_at, c.id;
        """;

    public async Task<SharedMaterials?> MaterialsAsync(Guid userId, Guid bookId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var grid = await conn.QueryMultipleAsync(new CommandDefinition(Materials, new { userId, bookId }, cancellationToken: ct));
        if (!await grid.ReadSingleAsync<bool>()) return null;
        return new SharedMaterials(
            (await grid.ReadAsync<SharedHighlight>()).AsList(),
            (await grid.ReadAsync<SharedNote>()).AsList(),
            (await grid.ReadAsync<SharedFlashcard>()).AsList());
    }
}

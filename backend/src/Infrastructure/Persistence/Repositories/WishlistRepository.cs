using Application.Catalog;
using Dapper;

namespace Infrastructure.Persistence.Repositories;

/// <summary>Dapper implementation of <see cref="IWishlistRepository"/>: <c>wishlist_items</c>, one row per (reader, work).</summary>
public sealed class WishlistRepository(AppDataSource dataSource) : IWishlistRepository
{
    private const string Columns = "id, user_id, ol_work_key AS work_key, title, author, cover_id, created_at";

    private const string SelectForUser = $"SELECT {Columns} FROM wishlist_items WHERE user_id = @userId ORDER BY created_at DESC, id";

    public async Task<IReadOnlyList<WishlistItem>> ListAsync(Guid userId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return (await conn.QueryAsync<WishlistItem>(new CommandDefinition(SelectForUser, new { userId }, cancellationToken: ct))).AsList();
    }

    // DO NOTHING on any conflict: the same work (a replay, another device) or an id already taken. The second
    // SELECT reads the statement's snapshot, so it finds the reader's row for the work only when the insert did not
    // add one. A row that another device committed while this insert waited is not in that snapshot: AddAsync
    // then asks again (SelectForWork). An id taken by another book or reader finds nothing.
    private const string Insert = $"""
        WITH added AS (
            INSERT INTO wishlist_items (id, user_id, ol_work_key, title, author, cover_id)
            VALUES (@Id, @UserId, @WorkKey, @Title, @Author, @CoverId)
            ON CONFLICT DO NOTHING
            RETURNING {Columns}, true AS created)
        SELECT * FROM added
        UNION ALL
        SELECT {Columns}, false FROM wishlist_items WHERE user_id = @UserId AND ol_work_key = @WorkKey
        """;

    private const string SelectForWork = $"SELECT {Columns}, false AS created FROM wishlist_items WHERE user_id = @UserId AND ol_work_key = @WorkKey";

    private sealed class AddedRow
    {
        public Guid Id { get; init; }
        public Guid UserId { get; init; }
        public string WorkKey { get; init; } = "";
        public string Title { get; init; } = "";
        public string? Author { get; init; }
        public int? CoverId { get; init; }
        public DateTimeOffset CreatedAt { get; init; }
        public bool Created { get; init; }
    }

    public async Task<(WishlistItem Item, bool Created)?> AddAsync(WishlistItem item, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        var row = await conn.QueryFirstOrDefaultAsync<AddedRow>(new CommandDefinition(Insert, item, cancellationToken: ct))
            ?? await conn.QueryFirstOrDefaultAsync<AddedRow>(new CommandDefinition(SelectForWork, item, cancellationToken: ct));
        if (row is null) return null;
        return (new WishlistItem
        {
            Id = row.Id,
            UserId = row.UserId,
            WorkKey = row.WorkKey,
            Title = row.Title,
            Author = row.Author,
            CoverId = row.CoverId,
            CreatedAt = row.CreatedAt,
        }, row.Created);
    }

    private const string Delete = "DELETE FROM wishlist_items WHERE user_id = @userId AND id = @id";

    public async Task<bool> RemoveAsync(Guid userId, Guid id, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(Delete, new { userId, id }, cancellationToken: ct)) > 0;
    }
}

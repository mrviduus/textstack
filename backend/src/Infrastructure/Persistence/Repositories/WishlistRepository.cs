using Application.Catalog;
using Dapper;

namespace Infrastructure.Persistence.Repositories;

/// <summary>
/// Dapper implementation of <see cref="IWishlistRepository"/>: the jsonb array <c>users.wishlist</c> (0023), one
/// element per work: <c>{id, workKey, title, author, coverId, createdAt}</c>. An id is unique per reader only.
/// </summary>
public sealed class WishlistRepository(AppDataSource dataSource) : IWishlistRepository
{
    private const string SelectForUser = """
        SELECT @userId AS user_id, w.id, w."workKey" AS work_key, w.title, w.author, w."coverId" AS cover_id, w."createdAt" AS created_at
        FROM identity.users u, jsonb_to_recordset(u.wishlist) AS w(id uuid, "workKey" text, title text, author text, "coverId" integer, "createdAt" timestamptz)
        WHERE u.id = @userId
        ORDER BY w."createdAt" DESC, w.id
        """;

    public async Task<IReadOnlyList<WishlistItem>> ListAsync(Guid userId, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return (await conn.QueryAsync<WishlistItem>(new CommandDefinition(SelectForUser, new { userId }, cancellationToken: ct))).AsList();
    }

    // The user row's lock orders two adds of one reader (two devices): the second reads the first's element.
    private const string LockUser = "SELECT true FROM identity.users WHERE id = @userId FOR NO KEY UPDATE";

    private const string Append = """
        UPDATE identity.users SET wishlist = wishlist || jsonb_build_array(jsonb_build_object(
            'id', @Id, 'workKey', @WorkKey, 'title', @Title, 'author', @Author, 'coverId', @CoverId, 'createdAt', now()))
        WHERE id = @UserId
        RETURNING now()
        """;

    public async Task<(WishlistItem Item, bool Created)?> AddAsync(WishlistItem item, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        await using var tx = await conn.BeginTransactionAsync(ct);
        if (!await conn.ExecuteScalarAsync<bool>(new CommandDefinition(LockUser, new { userId = item.UserId }, tx, cancellationToken: ct)))
            throw new InvalidOperationException($"No user {item.UserId} for a wishlist item.");

        var items = await conn.QueryAsync<WishlistItem>(new CommandDefinition(SelectForUser, new { userId = item.UserId }, tx, cancellationToken: ct));
        // The reader's element for the same work answers: a replay, or the same book from another device.
        if (items.FirstOrDefault(i => i.WorkKey == item.WorkKey) is { } same) return (same, false);
        // The id names another book of this reader.
        if (items.Any(i => i.Id == item.Id)) return null;

        var createdAt = await conn.ExecuteScalarAsync<DateTimeOffset>(new CommandDefinition(Append, item, tx, cancellationToken: ct));
        await tx.CommitAsync(ct);
        return (new WishlistItem
        {
            Id = item.Id,
            UserId = item.UserId,
            WorkKey = item.WorkKey,
            Title = item.Title,
            Author = item.Author,
            CoverId = item.CoverId,
            CreatedAt = createdAt,
        }, true);
    }

    // One statement: the UPDATE locks the row, and a concurrent change is read again before the WHERE and SET.
    private const string Remove = """
        UPDATE identity.users SET wishlist = (
            SELECT coalesce(jsonb_agg(e ORDER BY o), '[]') FROM jsonb_array_elements(wishlist) WITH ORDINALITY AS x(e, o)
            WHERE e->>'id' <> @id::text)
        WHERE id = @userId AND wishlist @> jsonb_build_array(jsonb_build_object('id', @id))
        """;

    public async Task<bool> RemoveAsync(Guid userId, Guid id, CancellationToken ct)
    {
        await using var conn = await dataSource.OpenConnectionAsync(ct);
        return await conn.ExecuteAsync(new CommandDefinition(Remove, new { userId, id }, cancellationToken: ct)) > 0;
    }
}

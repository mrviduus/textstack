namespace Application.Catalog;

/// <summary>One element of <c>users.wishlist</c>.</summary>
public sealed class WishlistItem
{
    public Guid Id { get; init; }
    public Guid UserId { get; init; }
    public string WorkKey { get; init; } = "";
    public string Title { get; init; } = "";
    public string? Author { get; init; }
    public int? CoverId { get; init; }
    public DateTimeOffset CreatedAt { get; init; }
}

/// <summary>The reader's "Want to read" list: one element per (reader, Open Library work).</summary>
public interface IWishlistRepository
{
    /// <summary>The reader's items, the newest first.</summary>
    Task<IReadOnlyList<WishlistItem>> ListAsync(Guid userId, CancellationToken ct);

    /// <summary>
    /// Adds the item. The reader's row for the same work answers when there is one (a replay, or the same book
    /// from another device); <c>Created</c> is false then. Null: the id names another book of this reader.
    /// </summary>
    Task<(WishlistItem Item, bool Created)?> AddAsync(WishlistItem item, CancellationToken ct);

    Task<bool> RemoveAsync(Guid userId, Guid id, CancellationToken ct);
}

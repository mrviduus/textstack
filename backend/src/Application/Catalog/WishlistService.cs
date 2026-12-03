using System.Text.RegularExpressions;
using Application.Sync;
using Contracts.Catalog;
using static Application.Sync.SyncValidation;

namespace Application.Catalog;

/// <summary>The /me/v2/wishlist use cases (#1752): list, add by the client's id, remove. Every session may use them, a guest too.</summary>
public sealed class WishlistService(IWishlistRepository wishlist)
{
    public const int MaxTitle = 500;

    // An Open Library work key, as "OL893415W". Compiled, never generated (ARM64 rule).
    public static readonly Regex WorkKeyPattern = new(@"^OL[0-9]{1,12}W\z", RegexOptions.Compiled);

    public async Task<SyncResult> ListAsync(Guid userId, CancellationToken ct) =>
        SyncResult.Ok(new WishlistDto((await wishlist.ListAsync(userId, ct)).Select(ToDto).ToList()));

    public async Task<SyncResult> AddAsync(Guid userId, Guid id, WishlistItemRequest r, CancellationToken ct)
    {
        if (r.WorkKey is null || !WorkKeyPattern.IsMatch(r.WorkKey)) return SyncResult.Invalid("workKey", "workKey is an Open Library work key, as OL893415W.");
        if ((RequiredText(r.Title, "title", MaxTitle) ?? Text(r.Author, "author", MaxTitle)) is { } invalid) return invalid;
        if (r.CoverId is <= 0) return SyncResult.Invalid("coverId", "coverId is a positive number.");

        var added = await wishlist.AddAsync(new WishlistItem
        {
            Id = id,
            UserId = userId,
            WorkKey = r.WorkKey,
            Title = r.Title!.Trim(),
            Author = string.IsNullOrWhiteSpace(r.Author) ? null : r.Author.Trim(),
            CoverId = r.CoverId,
        }, ct);
        return added is { } a ? SyncResult.Written(a.Created, ToDto(a.Item)) : SyncResult.IdConflict;
    }

    public async Task<SyncResult> RemoveAsync(Guid userId, Guid id, CancellationToken ct) =>
        await wishlist.RemoveAsync(userId, id, ct) ? SyncResult.NoContent : SyncResult.NotFound;

    private static WishlistItemDto ToDto(WishlistItem i) => new(i.Id, i.WorkKey, i.Title, i.Author, i.CoverId, i.CreatedAt);
}

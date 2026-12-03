using Application.Catalog;
using Application.Sync;
using Contracts.Friends;
using static Application.Sync.SyncValidation;

namespace Application.Friends;

/// <summary>
/// The friends use cases (#1758): the readers of a book, friend requests, friends, and the switch "Show me on book
/// cards". Only an account has friends; the endpoints refuse a guest before they call here.
/// </summary>
public sealed class FriendService(IFriendRepository friends)
{
    public const string Friends = "friends";
    public const string Cancel = "cancel";

    public async Task<SyncResult> ListAsync(Guid userId, CancellationToken ct)
    {
        var o = await friends.ListAsync(userId, ct);
        return SyncResult.Ok(new FriendsDto(o.Discoverable,
            o.Friends.Select(f => new FriendDto(f.UserId, f.Name, f.AvatarUrl)).ToList(),
            o.Incoming.Select(r => new IncomingFriendRequestDto(r.Id, r.FromUserId, r.FromName, r.FromAvatarUrl, r.BookTitle, r.CreatedAt)).ToList(),
            o.Outgoing.Select(r => new OutgoingFriendRequestDto(r.Id, r.ToUserId)).ToList()));
    }

    public async Task<SyncResult> SetDiscoverableAsync(Guid userId, DiscoverableRequest r, CancellationToken ct)
    {
        if (r.Discoverable is not { } on) return SyncResult.Invalid("discoverable", "discoverable is true or false.");
        await friends.SetDiscoverableAsync(userId, on, ct);
        return SyncResult.NoContent;
    }

    public async Task<SyncResult> ReadersAsync(Guid userId, string workKey, string? title, CancellationToken ct)
    {
        if (!WishlistService.WorkKeyPattern.IsMatch(workKey)) return SyncResult.Invalid("workKey", "workKey is an Open Library work key, as OL893415W.");
        if (RequiredText(title, "title", WishlistService.MaxTitle) is { } invalid) return invalid;
        var readers = await friends.ReadersAsync(userId, title!.Trim(), ct);
        return SyncResult.Ok(new BookReadersDto(readers.Select(r => new BookReaderDto(r.UserId, r.Name, r.AvatarUrl, r.IsFriend, r.Requested)).ToList()));
    }

    public async Task<SyncResult> RequestAsync(Guid userId, Guid id, FriendRequestRequest r, CancellationToken ct)
    {
        if (r.ToUserId is not { } to) return SyncResult.Invalid("toUserId", "toUserId is required.");
        if (r.WorkKey is not null && !WishlistService.WorkKeyPattern.IsMatch(r.WorkKey)) return SyncResult.Invalid("workKey", "workKey is an Open Library work key, as OL893415W.");
        if (Text(r.BookTitle, "bookTitle", WishlistService.MaxTitle) is { } invalid) return invalid;

        var (outcome, request) = await friends.RequestAsync(new FriendRequest
        {
            Id = id,
            FromUserId = userId,
            ToUserId = to,
            WorkKey = r.WorkKey,
            BookTitle = Blank(r.BookTitle),
        }, ct);
        return outcome switch
        {
            RequestOutcome.Created => SyncResult.Created(ToDto(request!)),
            RequestOutcome.Existing => SyncResult.Ok(ToDto(request!)),
            RequestOutcome.AlreadyFriends => SyncResult.Fail(SyncCodes.AlreadyFriends),
            RequestOutcome.IdConflict => SyncResult.IdConflict,
            _ => SyncResult.NotFound,
        };
    }

    public async Task<SyncResult> DecideAsync(Guid userId, Guid id, FriendDecisionRequest r, CancellationToken ct)
    {
        if (r.Decision is not (Friends or Cancel)) return SyncResult.Invalid("decision", "decision is friends or cancel.");
        return await friends.DecideAsync(userId, id, r.Decision == Friends, ct) is { } decided
            ? SyncResult.Ok(ToDto(decided))
            : SyncResult.NotFound;
    }

    public static FriendRequestDto ToDto(FriendRequest r) => new(r.Id, r.FromUserId, r.ToUserId, r.Status, r.BookTitle);

    private static string? Blank(string? text) => string.IsNullOrWhiteSpace(text) ? null : text.Trim();
}

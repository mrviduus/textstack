using Application.Catalog;
using Application.Sync;
using Contracts.Friends;
using Microsoft.Extensions.Logging;
using TextStack.Search.Domain;
using static Application.Sync.SyncValidation;

namespace Application.Friends;

/// <summary>
/// The friends use cases (#1758): the readers of a book, friend requests, friends, and the switch "Show me on book
/// cards". Only an account has friends; the endpoints refuse a guest before they call here.
/// </summary>
public sealed class FriendService(IFriendRepository friends, IBookGrantRepository grants, ILogger<FriendService>? logger = null, FounderSettings? founder = null)
{
    public const string Friends = "friends";
    public const string Cancel = "cancel";

    /// <summary>At most this many works in one counts request (a page of search results).</summary>
    public const int MaxCountWorks = 50;

    public async Task<SyncResult> ListAsync(Guid userId, CancellationToken ct)
    {
        var o = await friends.ListAsync(userId, ct);
        var messages = o.MessagesReadThrough is { } read && await FounderAsync(ct) is { } f && f.UserId != userId
            ? new MessagesDto(read, new FounderDto(f.UserId, f.Name, f.AvatarUrl, f.HasProfile))
            : null;
        return SyncResult.Ok(new FriendsDto(o.Discoverable,
            o.Friends.Select(f => new FriendDto(f.UserId, f.Name, f.AvatarUrl)).ToList(),
            o.Incoming.Select(r => new IncomingFriendRequestDto(r.Id, r.FromUserId, r.FromName, r.FromAvatarUrl, r.BookTitle, r.CreatedAt)).ToList(),
            o.Outgoing.Select(r => new OutgoingFriendRequestDto(r.Id, r.ToUserId)).ToList(), messages,
            (o.Blocked ?? []).Select(b => new FriendDto(b.UserId, b.Name, b.AvatarUrl)).ToList()));
    }

    private async Task<FounderAccount?> FounderAsync(CancellationToken ct) =>
        Blank(founder?.Email) is { } email ? await friends.FounderAsync(email, ct) : null;

    public async Task<SyncResult> MarkMessagesReadAsync(Guid userId, MessagesReadRequest r, CancellationToken ct)
    {
        if (r.Through is not >= 1) return SyncResult.Invalid("through", "through is the id of a message, 1 or more.");
        await friends.MarkMessagesReadAsync(userId, r.Through.Value, ct);
        return SyncResult.NoContent;
    }

    public async Task<SyncResult> SetDiscoverableAsync(Guid userId, DiscoverableRequest r, CancellationToken ct)
    {
        if (r.Discoverable is not { } on) return SyncResult.Invalid("discoverable", "discoverable is true or false.");
        await friends.SetDiscoverableAsync(userId, on, ct);
        return SyncResult.NoContent;
    }

    /// <summary>Removes a friend. Idempotent: 204 also when the two are not friends.</summary>
    public async Task<SyncResult> RemoveAsync(Guid userId, Guid friendUserId, CancellationToken ct)
    {
        await friends.RemoveAsync(userId, friendUserId, ct);
        return SyncResult.NoContent;
    }

    /// <summary>Idempotent: 204 also for an unknown account, so the answer never tells that one exists.</summary>
    public async Task<SyncResult> BlockAsync(Guid userId, Guid otherUserId, CancellationToken ct)
    {
        await friends.BlockAsync(userId, otherUserId, ct);
        return SyncResult.NoContent;
    }

    public async Task<SyncResult> UnblockAsync(Guid userId, Guid otherUserId, CancellationToken ct)
    {
        await friends.UnblockAsync(userId, otherUserId, ct);
        return SyncResult.NoContent;
    }

    /// <summary>The readers of a title. <paramref name="workKey"/> is checked, not matched; null for a card by title (#1876).</summary>
    public async Task<SyncResult> ReadersAsync(Guid userId, string? workKey, string? title, CancellationToken ct)
    {
        if (workKey is not null && !WorkKey.IsValid(workKey)) return SyncResult.Invalid("workKey", WorkKey.Rule);
        if (RequiredText(title, "title", WishlistService.MaxTitle) is { } invalid) return invalid;
        var readers = await friends.ReadersAsync(userId, title!.Trim(), ct);
        return SyncResult.Ok(new BookReadersDto(readers.Select(r => new BookReaderDto(r.UserId, r.Name, r.AvatarUrl, r.IsFriend, r.Requested, r.Fraction, r.CanAsk, r.BookTitle)).ToList()));
    }

    /// <summary>
    /// A bad shape fails the batch (400). A work whose title or author the readers list would refuse (blank, over 500
    /// characters, as Open Library may send) gets zeros and is not queried.
    /// </summary>
    public async Task<SyncResult> ReaderCountsAsync(Guid userId, ReaderCountsRequest r, CancellationToken ct)
    {
        if (r.Works is not { } works) return SyncResult.Invalid("works", "works is required.");
        if (works.Count > MaxCountWorks) return SyncResult.Invalid("works", $"works has at most {MaxCountWorks} items.");
        for (var i = 0; i < works.Count; i++)
        {
            if (works[i] is null) return SyncResult.Invalid($"works[{i}]", "A work is required.");
            if (works[i].WorkKey is not { } key || !WorkKey.IsValid(key))
                return SyncResult.Invalid($"works[{i}].workKey", "workKey is an Open Library work key, as OL893415W.");
        }

        var countable = works.Select(w => (RequiredText(w.Title, "title", WishlistService.MaxTitle) ?? Text(w.Author, "author", WishlistService.MaxTitle)) is null).ToList();
        var titles = works.Where((_, i) => countable[i]).Select(w => w.Title!.Trim()).ToList();
        var counts = titles.Count == 0 ? [] : await friends.ReaderCountsAsync(userId, titles, ct);
        var items = new List<ReaderCountDto>(works.Count);
        var next = 0;
        for (var i = 0; i < works.Count; i++)
        {
            var c = countable[i] ? counts[next++] : new ReaderCount();
            items.Add(new ReaderCountDto(works[i].WorkKey!, c.Readers, c.Friends));
        }
        return SyncResult.Ok(new ReaderCountsDto(items));
    }

    public async Task<SyncResult> RequestAsync(Guid userId, Guid id, FriendRequestRequest r, CancellationToken ct)
    {
        if (r.ToUserId is not { } to) return SyncResult.Invalid("toUserId", "toUserId is required.");
        if (r.WorkKey is not null && !WorkKey.IsValid(r.WorkKey)) return SyncResult.Invalid("workKey", WorkKey.Rule);
        if (Text(r.BookTitle, "bookTitle", WishlistService.MaxTitle) is { } invalid) return invalid;

        // Only with no book named: a request for one of the founder's books waits for the founder, as any other.
        var toFounder = Blank(r.BookTitle) is null && r.Ask != true && await FounderAsync(ct) is { } f && f.UserId == to;
        var (outcome, request) = await friends.RequestAsync(new FriendRequest
        {
            Id = id,
            FromUserId = userId,
            ToUserId = to,
            WorkKey = r.WorkKey,
            BookTitle = Blank(r.BookTitle),
            Ask = r.Ask == true,
            InviteCode = r.InviteCode,
            ToFounder = toFounder,
        }, ct);
        // The founder's welcome offered it, so the founder has said yes. 200, not 201: a new request (201) notifies the receiver.
        if (toFounder && request is { Status: FriendRequest.Pending, BookTitle: null } && request.FromUserId == userId
            && await friends.DecideAsync(to, request.Id, friends: true, ct) is { } accepted)
            (outcome, request) = (RequestOutcome.Existing, accepted);
        // Both want it: the caller's request accepted the other's pending one, which may name the caller's book. A request
        // that names no book ("Connect" on a public profile, ADR-041) says nothing of books, so it shares none.
        var share = outcome == RequestOutcome.Existing && r.BookTitle is not null && request is { DecidedNow: true } ? await ShareAsync(userId, request, ct) : null;
        return outcome switch
        {
            RequestOutcome.Created => SyncResult.Created(ToDto(request!)),
            RequestOutcome.Existing => SyncResult.Ok(ToDto(request!) with { Share = ShareCode(share) }),
            RequestOutcome.AlreadyFriends => SyncResult.Fail(SyncCodes.AlreadyFriends),
            RequestOutcome.IdConflict => SyncResult.IdConflict,
            _ => SyncResult.NotFound,
        };
    }

    public async Task<SyncResult> DecideAsync(Guid userId, Guid id, FriendDecisionRequest r, CancellationToken ct)
    {
        if (r.Decision is not (Friends or Cancel)) return SyncResult.Invalid("decision", "decision is friends or cancel.");
        return await DecideAndShareAsync(userId, id, r.Decision == Friends, ct) is ({ } decided, var share)
            ? SyncResult.Ok(ToDto(decided) with { Share = ShareCode(share) })
            : SyncResult.NotFound;
    }

    /// <summary>
    /// The receiver decides; an accepted request that names a book also lets the sender read the receiver's book of
    /// that title (#1798, owner decision 2026-12-04), as "Who can read" does. The app and the Telegram button both
    /// come here. Null decision: not the receiver's request. Null share: no book named, declined, or no such book.
    /// </summary>
    public async Task<(FriendRequest? Decided, GrantOutcome? Share)> DecideAndShareAsync(Guid userId, Guid id, bool accept, CancellationToken ct)
    {
        if (await friends.DecideAsync(userId, id, accept, ct) is not { } decided) return (null, null);
        return (decided, await ShareAsync(userId, decided, ct));
    }

    /// <summary>
    /// Only the call that accepted the request shares: a request decided before shares nothing again (the owner may have
    /// taken the book back in "Who can read" since). The accept is committed already, so a failed grant is logged and
    /// answers no share: the two are friends, and the owner can still share in "Who can read".
    /// </summary>
    private async Task<GrantOutcome?> ShareAsync(Guid receiverId, FriendRequest decided, CancellationToken ct)
    {
        if (!decided.DecidedNow || decided.Status != FriendRequest.Accepted || decided.BookTitle is null) return null;
        try
        {
            if (await grants.OwnBookByTitleAsync(receiverId, decided.BookTitle, ct) is not { } bookId) return null;
            var (share, _) = await grants.GrantAsync(receiverId, bookId, decided.FromUserId, null, BookGrantService.MaxReaders, ct);
            return share;
        }
        catch (Exception e) when (e is not OperationCanceledException)
        {
            logger?.LogError(e, "Sharing the book of accepted friend request {RequestId} failed", decided.Id);
            return null;
        }
    }

    private static string? ShareCode(GrantOutcome? share) => share switch
    {
        GrantOutcome.Created or GrantOutcome.Existing => "shared",
        GrantOutcome.Limit => "limit",
        GrantOutcome.NoContent => "no_content",
        _ => null,
    };

    public static FriendRequestDto ToDto(FriendRequest r) => new(r.Id, r.FromUserId, r.ToUserId, r.Status, r.BookTitle);

    private static string? Blank(string? text) => string.IsNullOrWhiteSpace(text) ? null : text.Trim();
}

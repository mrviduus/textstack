using Application.Sync;
using Contracts.Friends;

namespace Application.Friends;

/// <summary>
/// "Who can read" (#1763): the owner of a book lets friends read it, and takes it back. A granted book cannot be
/// granted further. The endpoints refuse a guest before they call here.
/// </summary>
public sealed class BookGrantService(IBookGrantRepository grants)
{
    /// <summary>At most this many friends per book.</summary>
    // The app's message "already has 5 readers" (packages/shared/src/i18n/en.json, shareLimit) says this number too.
    public const int MaxReaders = 5;

    public async Task<SyncResult> ListAsync(Guid userId, Guid bookId, CancellationToken ct) =>
        await grants.ListAsync(userId, bookId, ct) is { } friends
            ? SyncResult.Ok(new BookGrantsDto(friends.Select(ToDto).ToList()))
            : SyncResult.NotFound;

    public async Task<SyncResult> GrantAsync(Guid userId, Guid bookId, Guid friendUserId, CancellationToken ct)
    {
        var (outcome, friend) = await grants.GrantAsync(userId, bookId, friendUserId, MaxReaders, ct);
        return outcome switch
        {
            GrantOutcome.Created => SyncResult.Created(ToDto(friend!)),
            GrantOutcome.Existing => SyncResult.Ok(ToDto(friend!)),
            GrantOutcome.Limit => SyncResult.Fail(SyncCodes.GrantLimit),
            GrantOutcome.NoContent => SyncResult.Fail(SyncCodes.NoContent),
            _ => SyncResult.NotFound,
        };
    }

    /// <summary>Idempotent: 204 also when there was no live grant.</summary>
    public async Task<SyncResult> RevokeAsync(Guid userId, Guid bookId, Guid friendUserId, CancellationToken ct)
    {
        await grants.RevokeAsync(userId, bookId, friendUserId, ct);
        return SyncResult.NoContent;
    }

    public async Task<SyncResult> CompanionsAsync(Guid userId, Guid bookId, CancellationToken ct) =>
        await grants.CompanionsAsync(userId, bookId, ct) is { } companions
            ? SyncResult.Ok(new CompanionsDto(companions.Select(c => new CompanionDto(c.UserId, c.Name, c.AvatarUrl, c.Fraction, c.UpdatedAt)).ToList()))
            : SyncResult.NotFound;

    private static BookGrantDto ToDto(GrantFriend f) => new(f.UserId, f.Name, f.AvatarUrl, f.CanRead);
}

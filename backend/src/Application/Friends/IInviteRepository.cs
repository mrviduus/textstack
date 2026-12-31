namespace Application.Friends;

/// <summary>
/// The invite link of a reader (ADR-036): <c>users.invite_code</c>. Who holds the code sees the name and the photo, and
/// can send a friend request (<see cref="FriendRequest.InviteCode"/>). It opens no book and makes no friends by itself.
/// </summary>
public interface IInviteRepository
{
    /// <summary>The reader's code, made on the first call. Null: a guest, or no such account.</summary>
    Task<Guid?> GetOrCreateAsync(Guid userId, CancellationToken ct);

    /// <summary>The link stops. The next <see cref="GetOrCreateAsync"/> makes another code. Idempotent.</summary>
    Task TurnOffAsync(Guid userId, CancellationToken ct);

    /// <summary>Whose code it is. Null: nobody's, or turned off.</summary>
    Task<FriendAccount?> FindAsync(Guid code, CancellationToken ct);
}

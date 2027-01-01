namespace Application.Friends;

/// <summary>One row of <c>friend_requests</c>, with the sender's name and picture when a query reads them.</summary>
public sealed class FriendRequest
{
    public const string Pending = "pending";
    public const string Accepted = "accepted";
    public const string Cancelled = "cancelled";

    public Guid Id { get; init; }
    public Guid FromUserId { get; init; }
    public Guid ToUserId { get; init; }
    public string? WorkKey { get; init; }
    public string? BookTitle { get; init; }
    public string Status { get; init; } = Pending;
    public DateTimeOffset CreatedAt { get; init; }

    /// <summary>Set by a decide: true only for the call that moved the request from pending (#1798: it shares the book once).</summary>
    public bool DecidedNow { get; init; }

    /// <summary>Set by a decide: the two were friends already, so the accept was an "Ask to read" (#1801).</summary>
    public bool WereFriends { get; init; }

    /// <summary>On a new request only, never stored: an explicit "Ask to read" (#1801), the only request between friends.</summary>
    public bool Ask { get; init; }

    /// <summary>On a new request only, never stored: the code of the receiver's invite link (ADR-036).</summary>
    public Guid? InviteCode { get; init; }

    /// <summary>On a new request only, never stored: the receiver is the founder, who takes a request from any account (story 19).</summary>
    public bool ToFounder { get; init; }
    public string? FromName { get; init; }
    public string? FromAvatarUrl { get; init; }
}

/// <summary>Another account as the caller sees it: a friend, or a reader of a book.</summary>
public sealed class FriendAccount
{
    public Guid UserId { get; init; }
    public string? Name { get; init; }
    public string? AvatarUrl { get; init; }
    public bool IsFriend { get; init; }
    public bool Requested { get; init; }

    /// <summary>"Ask to read" (#1801): a friend who owns the book, whose copy the caller does not read yet.</summary>
    public bool CanAsk { get; init; }

    /// <summary>A friend's place (0 to 1) in a book the two share; null for a book they do not share, a stranger, or before they open it.</summary>
    public decimal? Fraction { get; init; }

    /// <summary>The title of the reader's matching book (#1875): it can differ from the card's, as "…: Volume 2".</summary>
    public string? BookTitle { get; init; }
}

/// <summary>The readers of one title: <c>Readers</c> as the readers list counts them, and the friends among them.</summary>
public sealed class ReaderCount
{
    public int Readers { get; init; }
    public int Friends { get; init; }
}

/// <summary><c>MessagesReadThrough</c>: null for an account from before the messages (0047).</summary>
public sealed record FriendsOverview(bool Discoverable, IReadOnlyList<FriendAccount> Friends,
    IReadOnlyList<FriendRequest> Incoming, IReadOnlyList<FriendRequest> Outgoing, int? MessagesReadThrough = null,
    IReadOnlyList<FriendAccount>? Blocked = null);

/// <summary>
/// The account that welcomes new readers (story 19), by its email. Null: nobody does. Its friend is who asks: a request that
/// names no book is accepted at once.
/// </summary>
public sealed record FounderSettings(string? Email);

/// <summary><c>HasProfile</c>: a book is on the public profile, so "See my books" shows something.</summary>
public sealed class FounderAccount
{
    public Guid UserId { get; init; }
    public string? Name { get; init; }
    public string? AvatarUrl { get; init; }
    public bool HasProfile { get; init; }
}

public enum RequestOutcome { Created, Existing, AlreadyFriends, IdConflict, NotFound }

/// <summary><c>friend_requests</c> (an accepted request is a friendship) and <c>users.discoverable</c>. Every method is for an account, never a guest.</summary>
public interface IFriendRepository
{
    Task<FriendsOverview> ListAsync(Guid userId, CancellationToken ct);

    Task SetDiscoverableAsync(Guid userId, bool discoverable, CancellationToken ct);

    /// <summary>The account with this email. Null: no such account, or a guest.</summary>
    Task<FounderAccount?> FounderAsync(string email, CancellationToken ct);

    /// <summary>The reader opened the message with this id. The number never goes down.</summary>
    Task MarkMessagesReadAsync(Guid userId, int through, CancellationToken ct);

    /// <summary>
    /// The accounts, not the caller, with a live book of this title (trimmed, any case): only discoverable
    /// ones, a friend too. Friends first, each with the fraction of a book the two share. No author match.
    /// </summary>
    Task<IReadOnlyList<FriendAccount>> ReadersAsync(Guid userId, string title, CancellationToken ct);

    /// <summary>
    /// For each title, in the same order: the count of <see cref="ReadersAsync"/>'s accounts (without its limit of 50),
    /// and the friends among them. One round trip.
    /// </summary>
    Task<IReadOnlyList<ReaderCount>> ReaderCountsAsync(Guid userId, IReadOnlyList<string> titles, CancellationToken ct);

    /// <summary>
    /// Adds the request. The book title is kept only when the receiver has a live book of that title (their
    /// spelling, at most 200 characters). Existing answers with a row already there:
    /// <list type="bullet">
    /// <item>a replay of the id;</item>
    /// <item>the sender's pending request to the receiver;</item>
    /// <item>the receiver's pending request to the sender, which this accepts: the two are friends;</item>
    /// <item>the sender's request the receiver declined in the last 30 days (no new request).</item>
    /// </list>
    /// NotFound: the receiver is not a discoverable account, has no public book and the code is not of their invite link
    /// (or the receiver is the sender). The request is set only for Created
    /// and Existing.
    /// </summary>
    Task<(RequestOutcome Outcome, FriendRequest? Request)> RequestAsync(FriendRequest request, CancellationToken ct);

    /// <summary>
    /// The receiver decides a pending request; accepted makes the pair friends. A request decided already answers
    /// as it is. Null: no such request to this user. The result carries the sender's name.
    /// </summary>
    Task<FriendRequest?> DecideAsync(Guid userId, Guid id, bool friends, CancellationToken ct);

    /// <summary>
    /// The two are friends no more, for both of them: the requests of the pair go, and so do the books each lets the
    /// other read (as "Who can read" takes one back). Nothing happens to the requests of two who are not friends.
    /// </summary>
    Task RemoveAsync(Guid userId, Guid friendUserId, CancellationToken ct);

    /// <summary>
    /// The caller blocks another account: as <see cref="RemoveAsync"/>, and a request that waits goes too. From now on
    /// neither finds the other, and no request goes between them. Nothing happens for an unknown account or a guest.
    /// </summary>
    Task BlockAsync(Guid userId, Guid otherUserId, CancellationToken ct);

    /// <summary>Ends the caller's own block. The two are not friends again, and no book comes back.</summary>
    Task UnblockAsync(Guid userId, Guid otherUserId, CancellationToken ct);
}

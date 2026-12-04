namespace Application.Friends;

/// <summary>A friend of the owner, and whether the friend can read the book now (a live grant).</summary>
public sealed class GrantFriend
{
    public Guid UserId { get; init; }
    public string? Name { get; init; }
    public string? AvatarUrl { get; init; }
    public bool CanRead { get; init; }
}

/// <summary>Another reader of the same shared book, with the place in their own copy (null: not opened yet).</summary>
public sealed class Companion
{
    public Guid UserId { get; init; }
    public string? Name { get; init; }
    public string? AvatarUrl { get; init; }
    public decimal? Fraction { get; init; }
    public DateTimeOffset? UpdatedAt { get; init; }
}

public enum GrantOutcome { Created, Existing, NotFound, NoContent, Limit }

/// <summary>
/// Book grants (#1763): the owner of a book lets a friend read it. A grant gives the friend a books row
/// and a book_files row that name the owner's stored bytes (no copy of the file). Every method is for an account.
/// </summary>
public interface IBookGrantRepository
{
    /// <summary>Every friend of the caller, with <c>CanRead</c> for this book. Null: not the caller's own live book, or a granted book.</summary>
    Task<IReadOnlyList<GrantFriend>?> ListAsync(Guid userId, Guid bookId, CancellationToken ct);

    /// <summary>
    /// Lets the friend read the book: a new books row of the friend that copies the book's metadata and current file.
    /// Existing: a live grant is there already. NotFound: not a friend, or not the caller's own live book.
    /// NoContent: the server holds no bytes of the current file. Limit: the book has <paramref name="limit"/> live grants.
    /// The friend is set for Created and Existing.
    /// </summary>
    Task<(GrantOutcome Outcome, GrantFriend? Friend)> GrantAsync(Guid userId, Guid bookId, Guid friendUserId, int limit, CancellationToken ct);

    /// <summary>The caller's own live book of this title (not a granted one), the oldest; null when none.</summary>
    Task<Guid?> OwnBookByTitleAsync(Guid userId, string title, CancellationToken ct);

    /// <summary>Ends the live grant, if any: the friend's book is removed and stops naming the owner's bytes.</summary>
    Task RevokeAsync(Guid userId, Guid bookId, Guid friendUserId, CancellationToken ct);

    /// <summary>
    /// The other readers of a shared book: for the owner, the live grantees; for a grantee, only the owner (never the
    /// owner's other friends). Empty for a book nobody shares. Null: not the caller's book.
    /// </summary>
    Task<IReadOnlyList<Companion>?> CompanionsAsync(Guid userId, Guid bookId, CancellationToken ct);
}

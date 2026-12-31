namespace Application.Friends;

/// <summary>A friend of the owner, and whether the friend can read the book now (a live grant).</summary>
public sealed class GrantFriend
{
    public Guid UserId { get; init; }
    public string? Name { get; init; }
    public string? AvatarUrl { get; init; }
    public bool CanRead { get; init; }

    /// <summary>One of <see cref="GrantModes"/>; null when the friend cannot read the book.</summary>
    public string? Mode { get; init; }
}

/// <summary>What a grant opens to the friend (<c>reading.books.grant_mode</c>, ADR-036).</summary>
public static class GrantModes
{
    /// <summary>The book only. A grant with no stored mode means this.</summary>
    public const string Book = "book";

    /// <summary>"Read together": the book, and the owner's materials of it, those added later too.</summary>
    public const string Together = "together";
}

/// <summary>The owner's materials of one book, as the friend reads them. Each type holds only what the friend may see.</summary>
public sealed record SharedMaterials(IReadOnlyList<SharedHighlight> Highlights, IReadOnlyList<SharedNote> Notes, IReadOnlyList<SharedFlashcard> Flashcards);

public sealed class SharedHighlight
{
    public Guid Id { get; init; }
    public string SelectedText { get; init; } = "";
    public string? NoteText { get; init; }
    public string Color { get; init; } = "";
    public string? Cfi { get; init; }
    public DateTimeOffset CreatedAt { get; init; }
}

/// <summary>The owner's own note (<c>reader</c>) or a saved insight of the assistant (<c>mcp</c>); the whole book when it has no chapter.</summary>
public sealed class SharedNote
{
    public Guid Id { get; init; }
    public string? ChapterKey { get; init; }
    public string Text { get; init; } = "";
    public string Source { get; init; } = "";
    public DateTimeOffset CreatedAt { get; init; }
}

public sealed class SharedFlashcard
{
    public Guid Id { get; init; }
    public string? ChapterKey { get; init; }
    public string Question { get; init; } = "";
    public string Answer { get; init; } = "";
    public DateTimeOffset CreatedAt { get; init; }
}

/// <summary>Another reader of the same shared book, with the place in their own copy (null: not opened yet).</summary>
public sealed class Companion
{
    public Guid UserId { get; init; }
    public string? Name { get; init; }
    public string? AvatarUrl { get; init; }
    public decimal? Fraction { get; init; }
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
    /// The friend is set for Created and Existing. <paramref name="mode"/> (<see cref="GrantModes"/>): null keeps the mode
    /// of a live grant and makes a new one, or one that comes back, <see cref="GrantModes.Book"/>.
    /// </summary>
    Task<(GrantOutcome Outcome, GrantFriend? Friend)> GrantAsync(Guid userId, Guid bookId, Guid friendUserId, string? mode, int limit, CancellationToken ct);

    /// <summary>The caller's own live book of this title (not a granted one), the oldest; null when none.</summary>
    Task<Guid?> OwnBookByTitleAsync(Guid userId, string title, CancellationToken ct);

    /// <summary>Ends the live grant, if any: the friend's book is removed and stops naming the owner's bytes.</summary>
    Task RevokeAsync(Guid userId, Guid bookId, Guid friendUserId, CancellationToken ct);

    /// <summary>
    /// The other readers of a shared book: for the owner, the live grantees; for a grantee, only the owner (never the
    /// owner's other friends). Empty for a book nobody shares. Null: not the caller's book.
    /// </summary>
    Task<IReadOnlyList<Companion>?> CompanionsAsync(Guid userId, Guid bookId, CancellationToken ct);

    /// <summary>
    /// The owner's materials for the caller's granted book. Null unless the grant is live in the mode
    /// <see cref="GrantModes.Together"/>, the owner's book is live and their own, and the two are friends.
    /// </summary>
    Task<SharedMaterials?> MaterialsAsync(Guid userId, Guid bookId, CancellationToken ct);
}

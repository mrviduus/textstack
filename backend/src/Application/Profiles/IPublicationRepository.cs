namespace Application.Profiles;

/// <summary>
/// The books that readers show on their public profiles (<c>reading.books.published_at</c>, ADR-041). A friend's book
/// (a grant) and a removed book are never published.
/// </summary>
public interface IPublicationRepository
{
    /// <summary>Publishes the reader's own live book; when it was published (a repeat keeps the first time). Null: no such book.</summary>
    Task<DateTimeOffset?> PublishAsync(Guid userId, Guid bookId, CancellationToken ct);

    /// <summary>Takes the book back; nothing happens when it is not published.</summary>
    Task UnpublishAsync(Guid userId, Guid bookId, CancellationToken ct);

    /// <summary>The reader's published books, the last published first.</summary>
    Task<IReadOnlyList<PublishedBook>> ListAsync(Guid userId, CancellationToken ct);

    /// <summary>One published book of the reader; null when it is not published.</summary>
    Task<PublishedBook?> GetAsync(Guid userId, Guid bookId, CancellationToken ct);
}

/// <summary>What the public may know of a book, and where its cover is (<c>CoverKey</c> never leaves the server).</summary>
public sealed class PublishedBook
{
    public Guid Id { get; init; }
    public string Title { get; init; } = "";
    public string? Author { get; init; }
    public string? CoverKey { get; init; }

    /// <summary>When the cover was stored; null without a cover.</summary>
    public DateTimeOffset? CoverVersion { get; init; }
}

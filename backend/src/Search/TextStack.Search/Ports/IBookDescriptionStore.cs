using TextStack.Search.Domain;

namespace TextStack.Search.Ports;

/// <summary>
/// The books that have no description (#1877). Each book is claimed once: a book with no match in the catalog is
/// never asked again. The adapter is the database.
/// </summary>
public interface IBookDescriptionStore
{
    /// <summary>Claims up to <paramref name="limit"/> live books with no description and no look yet, the newest first.</summary>
    Task<IReadOnlyList<BookToDescribe>> ClaimAsync(int limit, CancellationToken ct);

    /// <summary>Writes the description, if the book still has none; a new revision, so the devices sync it.</summary>
    Task SaveAsync(BookToDescribe book, string description, CancellationToken ct);

    /// <summary>The catalog did not answer: the book is asked again later.</summary>
    Task ReleaseAsync(BookToDescribe book, CancellationToken ct);
}

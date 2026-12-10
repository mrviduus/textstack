using TextStack.Search.Domain;

namespace TextStack.Search.Ports;

/// <summary>
/// The books that have no description (#1877). A claim leases a book: with no answer (the catalog down, a stop, an
/// error) it comes back by itself later. A description or a "no match" ends it: the book is never asked again. The
/// adapter is the database.
/// </summary>
public interface IBookDescriptionStore
{
    /// <summary>Claims up to <paramref name="limit"/> live uploads with an author and no description, the newest first.</summary>
    Task<IReadOnlyList<BookToDescribe>> ClaimAsync(int limit, CancellationToken ct);

    /// <summary>Writes the description, if the book still has none. The book is done.</summary>
    Task SaveAsync(BookToDescribe book, string description, CancellationToken ct);

    /// <summary>The catalog has no match: the book is done, with no description.</summary>
    Task NoMatchAsync(BookToDescribe book, CancellationToken ct);
}

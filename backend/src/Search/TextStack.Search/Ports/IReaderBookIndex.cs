using TextStack.Search.Domain;

namespace TextStack.Search.Ports;

/// <summary>
/// The books of other readers that a reader may see (#1876): of friends, and of readers who show themselves on book
/// cards. Never the reader's own books, never a guest's. The adapter is the database.
/// </summary>
public interface IReaderBookIndex
{
    /// <summary>
    /// The books whose title has the words, one per title key: the start of the title first, then friends. Word by word
    /// (#1925): each word of the query starts a word of the title, in any order. A stranger's title also starts with the
    /// first word, of 3 letters or more (privacy). Never a title the reader has.
    /// </summary>
    Task<IReadOnlyList<ReaderBook>> FindAsync(Guid userId, string words, int limit, CancellationToken ct);
}

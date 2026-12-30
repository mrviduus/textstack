using TextStack.Search.Domain;
using TextStack.Search.Ports;

namespace TextStack.Search.Application;

/// <summary>
/// The suggestions while a reader types (#1876). Two groups, asked apart so that the slow one never holds the fast
/// one: the books of other readers (the database) and Open Library (a network call, cached).
/// </summary>
public sealed class SuggestService(IReaderBookIndex readers, ICatalogSource catalog)
{
    /// <summary>The size of each group.</summary>
    public const int Top = 5;

    /// <summary>Open Library is asked from this many characters: shorter words match too much and cost a call each.</summary>
    public const int CatalogMinLength = 3;

    /// <summary>The readers' group is asked from this many characters (the server's rule, not only the app's).</summary>
    public const int ReadersMinLength = 2;

    /// <summary>The books of discoverable readers (friends or not) with the words in the title. Nothing for a guest.</summary>
    public Task<IReadOnlyList<ReaderBook>> ReaderBooksAsync(Guid userId, bool isGuest, SearchQuery query, CancellationToken ct) =>
        isGuest || query.Text.Length < ReadersMinLength
            ? Task.FromResult<IReadOnlyList<ReaderBook>>([])
            : readers.FindAsync(userId, query.Text, Top, ct);

    /// <summary>The first books of an Open Library search. A failure throws <see cref="CatalogUnavailableException"/>.</summary>
    public async Task<IReadOnlyList<CatalogBook>> CatalogAsync(SearchQuery query, CancellationToken ct) =>
        query.Text.Length < CatalogMinLength ? [] : [.. (await catalog.SearchAsync(query, ct)).Take(Top)];
}

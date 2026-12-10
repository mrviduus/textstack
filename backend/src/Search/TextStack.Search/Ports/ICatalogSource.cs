using TextStack.Search.Domain;

namespace TextStack.Search.Ports;

/// <summary>
/// The book catalog (#1752). TextStack keeps no catalog of its own: the adapter is Open Library. A failure throws
/// <see cref="CatalogUnavailableException"/>.
/// </summary>
public interface ICatalogSource
{
    Task<IReadOnlyList<CatalogBook>> SearchAsync(SearchQuery query, CancellationToken ct);

    /// <summary>The book card. Null: the catalog has no such work.</summary>
    Task<CatalogWork?> GetWorkAsync(string workKey, CancellationToken ct);
}

using TextStack.Search.Domain;
using TextStack.Search.Ports;

namespace TextStack.Search.Application;

/// <summary>
/// A book whose file has no description gets one from the catalog (#1877), once. Only a strict match: the full
/// title (the subtitle kept: Volume 1 is not Volume 2) and the author. No match, no description: a wrong one is
/// worse than none.
/// </summary>
public sealed class DescriptionService(ICatalogSource catalog, IBookDescriptionStore store)
{
    /// <summary>The longest description kept, as the reading screen keeps from a file (describe.mjs).</summary>
    public const int MaxDescription = 4000;

    /// <summary>Looks up the next books. Returns how many got a description. The catalog down: the rest wait.</summary>
    public async Task<int> FillNextAsync(int limit, CancellationToken ct)
    {
        var books = await store.ClaimAsync(limit, ct);
        var filled = 0;
        for (var i = 0; i < books.Count; i++)
        {
            string? description;
            try { description = await FindAsync(books[i], ct); }
            catch (CatalogUnavailableException)
            {
                foreach (var book in books.Skip(i)) await store.ReleaseAsync(book, ct);
                break;
            }
            if (description is null) continue;
            await store.SaveAsync(books[i], description, ct);
            filled++;
        }
        return filled;
    }

    private async Task<string?> FindAsync(BookToDescribe book, CancellationToken ct)
    {
        var query = SearchQuery.From(book.Author is null ? book.Title : $"{book.Title} {book.Author}") ?? SearchQuery.From(book.Title);
        if (query is null) return null;
        var title = TitleKey.Full(book.Title);
        var match = (await catalog.SearchAsync(query, ct)).FirstOrDefault(b => TitleKey.Full(b.Title) == title && SameAuthor(book.Author, b.Author));
        if (match is null) return null;
        var text = (await catalog.GetWorkAsync(match.WorkKey, ct))?.Description?.Trim();
        return string.IsNullOrEmpty(text) ? null : text.Length > MaxDescription ? text[..MaxDescription] : text;
    }

    /// <summary>
    /// The catalog's first author is one of the book's ("Alex Xu, Sahn Lam" has "Alex Xu"). A book with no author
    /// takes the title alone; a catalog work with no author never matches a book that has one.
    /// </summary>
    public static bool SameAuthor(string? bookAuthors, string? catalogAuthor)
    {
        if (string.IsNullOrWhiteSpace(bookAuthors)) return true;
        if (string.IsNullOrWhiteSpace(catalogAuthor)) return false;
        var wanted = Name(catalogAuthor);
        return bookAuthors.Replace(" and ", ",", StringComparison.OrdinalIgnoreCase).Split([',', ';', '&'])
            .Any(a => Name(a) == wanted);
    }

    private static string Name(string name) => string.Join(' ', name.ToLowerInvariant().Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
}

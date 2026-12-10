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

    /// <summary>
    /// Looks up the next books. Returns how many got a description. A book whose look fails keeps its one look (so a
    /// book that always fails never blocks the queue); the books after it wait for the next run, also on a stop.
    /// ponytail: during an outage of Open Library one book a run loses its look; reset description_checked_at to ask again.
    /// </summary>
    public async Task<int> FillNextAsync(int limit, CancellationToken ct)
    {
        var books = await store.ClaimAsync(limit, ct);
        var filled = 0;
        var next = 0;
        try
        {
            for (; next < books.Count; next++)
            {
                string? description;
                try { description = await FindAsync(books[next], ct); }
                catch (CatalogUnavailableException) { next++; break; }
                if (description is null) continue;
                await store.SaveAsync(books[next], description, ct);
                filled++;
            }
        }
        finally
        {
            // Not looked at (Open Library down, a stop, an error): back in the queue. Not the caller's token: it may be cancelled.
            foreach (var book in books.Skip(next)) await store.ReleaseAsync(book, CancellationToken.None);
        }
        return filled;
    }

    private async Task<string?> FindAsync(BookToDescribe book, CancellationToken ct)
    {
        var query = SearchQuery.From(book.Author is null ? book.Title : $"{book.Title} {book.Author}") ?? SearchQuery.From(book.Title);
        if (query is null) return null;
        var title = TitleKey.Full(book.Title);
        // Open Library keeps the subtitle apart: "Sapiens" + "A Brief History of Humankind".
        bool SameTitle(CatalogBook b) =>
            TitleKey.Full(b.Title) == title || (b.Subtitle is { Length: > 0 } sub && TitleKey.Full($"{b.Title}: {sub}") == title);
        var match = (await catalog.SearchAsync(query, ct)).FirstOrDefault(b => SameTitle(b) && SameAuthor(book.Author, b.Author));
        if (match is null) return null;
        var text = (await catalog.GetWorkAsync(match.WorkKey, ct))?.Description?.Trim();
        if (string.IsNullOrEmpty(text)) return null;
        if (text.Length <= MaxDescription) return text;
        // Never half of a surrogate pair (an emoji at the cut).
        var cut = char.IsHighSurrogate(text[MaxDescription - 1]) ? MaxDescription - 1 : MaxDescription;
        return text[..cut];
    }

    /// <summary>
    /// The catalog's first author is one of the book's ("Alex Xu, Sahn Lam" has "Alex Xu"; "Herbert, Frank" is "Frank
    /// Herbert"). A book with no author never matches: a title alone takes the text of any book of that title.
    /// </summary>
    public static bool SameAuthor(string? bookAuthors, string? catalogAuthor)
    {
        if (string.IsNullOrWhiteSpace(bookAuthors) || string.IsNullOrWhiteSpace(catalogAuthor)) return false;
        var wanted = Name(catalogAuthor);
        var parts = bookAuthors.Replace(" and ", ",", StringComparison.OrdinalIgnoreCase).Split([',', ';', '&']);
        // "Last, First": one comma between two one-word parts is one name, written the other way.
        var reversed = parts.Length == 2 ? Name($"{parts[1]} {parts[0]}") : null;
        return reversed == wanted || parts.Any(a => Name(a) == wanted);
    }

    private static string Name(string name) => string.Join(' ', name.ToLowerInvariant().Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
}

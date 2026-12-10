using System.Buffers;
using System.Text;
using System.Text.RegularExpressions;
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
    /// Looks up the next books. Returns how many got a description. A book with no answer (Open Library down, an
    /// error) keeps its lease and comes back later by itself; the run stops at the first outage. A stop cancels.
    /// </summary>
    public async Task<int> FillNextAsync(int limit, CancellationToken ct)
    {
        var filled = 0;
        foreach (var book in await store.ClaimAsync(limit, ct))
        {
            string? description;
            try { description = await FindAsync(book, ct); }
            catch (CatalogUnavailableException) { break; }
            if (description is null) await store.NoMatchAsync(book, ct);
            else
            {
                await store.SaveAsync(book, description, ct);
                filled++;
            }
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
        var text = Clean((await catalog.GetWorkAsync(match.WorkKey, ct))?.Description);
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
        var oneWord = (string p) => p.Trim().Length > 0 && !p.Trim().Contains(' ');
        var reversed = parts.Length == 2 && oneWord(parts[0]) && oneWord(parts[1]) ? Name($"{parts[1]} {parts[0]}") : null;
        return reversed == wanted || parts.Any(a => Name(a) == wanted);
    }

    // Open Library's descriptions are Markdown: "([source][1])", "[1]: https://…" lines, and notes after a line of
    // dashes. The book card shows plain text. Also no NUL and no half of a surrogate pair (PostgreSQL refuses them).
    private static readonly Regex Divider = new(@"^\s*-{3,}\s*$", RegexOptions.Compiled | RegexOptions.Multiline);
    private static readonly Regex RefLine = new(@"^\s*\[\d+\]:\s*\S+.*$", RegexOptions.Compiled | RegexOptions.Multiline);
    private static readonly Regex RefUse = new(@"\s*\(\[source\]\[\d+\]\)|\[([^\]]+)\]\[\d+\]", RegexOptions.Compiled | RegexOptions.IgnoreCase);

    /// <summary>The description as plain text: no Markdown links, no notes after a divider, no NUL, no lone surrogate.</summary>
    public static string? Clean(string? markdown)
    {
        if (markdown is null) return null;
        var text = markdown.Replace("\r\n", "\n");
        if (Divider.Match(text) is { Success: true } divider) text = text[..divider.Index];
        text = RefLine.Replace(text, "");
        text = RefUse.Replace(text, m => m.Groups[1].Success ? m.Groups[1].Value : "");
        // A lone surrogate does not decode (InvalidData): dropped with the NULs. A real U+FFFD stays.
        var plain = new StringBuilder(text.Length);
        for (var rest = text.AsSpan(); !rest.IsEmpty;)
        {
            if (Rune.DecodeFromUtf16(rest, out var r, out var n) == OperationStatus.Done && r.Value != 0) plain.Append(rest[..n]);
            rest = rest[n..];
        }
        return plain.ToString().Trim();
    }

    private static string Name(string name) => string.Join(' ', name.ToLowerInvariant().Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
}

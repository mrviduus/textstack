using System.Net;
using System.Text.Json;
using Microsoft.Extensions.Caching.Memory;
using TextStack.Search.Domain;
using TextStack.Search.Ports;

namespace TextStack.Search.Adapters.OpenLibrary;

/// <summary>
/// The catalog of TextStack is Open Library (#1752): free, no key. The API asks it for the reader, and the answers are
/// cached for an hour. Only the cover pictures come to the app straight from covers.openlibrary.org (the privacy page
/// says so). A failure of Open Library throws <see cref="CatalogUnavailableException"/>.
/// </summary>
public sealed class OpenLibraryCatalog(HttpClient http, IMemoryCache cache) : ICatalogSource
{
    public static readonly Uri BaseAddress = new("https://openlibrary.org/");
    public const string UserAgent = "TextStack/1.0 (+https://textstack.app)";
    private const int SearchLimit = 20;
    // ponytail: no cache size limit; the per-user rate limit bounds the entries. Add a SizeLimit if memory grows.
    private static readonly TimeSpan CacheFor = TimeSpan.FromHours(1);

    public Task<IReadOnlyList<CatalogBook>> SearchAsync(SearchQuery query, CancellationToken ct) =>
        Cached($"ol:search:{query.Text.ToLowerInvariant()}", ct, async () =>
        {
            var url = $"search.json?q={Uri.EscapeDataString(query.Text)}&fields=key,title,subtitle,author_name,cover_i,first_publish_year&limit={SearchLimit}";
            using var doc = await GetJsonAsync(url, ct) ?? throw new HttpRequestException("Open Library search answered 404.");
            var items = new List<CatalogBook>();
            foreach (var d in Array(doc.RootElement, "docs"))
            {
                if (WorkKey.FromPath(Str(d, "key")) is not { } key || Str(d, "title") is not { } title) continue;
                items.Add(new(key, title, Array(d, "author_name").Select(a => a.GetString()).FirstOrDefault(), Int(d, "cover_i"), Int(d, "first_publish_year"), Str(d, "subtitle")));
            }
            return (IReadOnlyList<CatalogBook>)items;
        });

    /// <summary>The book card. Null: Open Library has no such work.</summary>
    public Task<CatalogWork?> GetWorkAsync(string workKey, CancellationToken ct) =>
        Cached($"ol:work:{workKey}", ct, async () =>
        {
            using var work = await GetJsonAsync($"works/{workKey}.json", ct);
            if (work is null) return (CatalogWork?)null;
            var w = work.RootElement;
            string? author = null;
            var authorKey = Array(w, "authors").Select(a => a.TryGetProperty("author", out var x) ? Str(x, "key") : null).FirstOrDefault(k => k is not null);
            if (authorKey is not null && authorKey.StartsWith("/authors/", StringComparison.Ordinal))
            {
                // The card is still the card without its author: a failed author lookup is no author.
                try
                {
                    using var a = await GetJsonAsync($"{authorKey.TrimStart('/')}.json", ct);
                    author = a is null ? null : Str(a.RootElement, "name");
                }
                catch (Exception e) when (e is HttpRequestException || (e is TaskCanceledException && !ct.IsCancellationRequested)) { }
            }
            var description = w.TryGetProperty("description", out var dsc)
                ? dsc.ValueKind == JsonValueKind.String ? dsc.GetString() : Str(dsc, "value")
                : null;
            var cover = Array(w, "covers").Where(c => c.ValueKind == JsonValueKind.Number && c.GetInt32() > 0).Select(c => (int?)c.GetInt32()).FirstOrDefault();
            return new CatalogWork(new(workKey, Str(w, "title") ?? workKey, author, cover, Year(Str(w, "first_publish_date"))), description);
        });

    /// <summary>The cached answer, or a new one. A failure of Open Library (an error, no answer in time) is
    /// <see cref="CatalogUnavailableException"/>; the caller's own cancel stays a cancel.</summary>
    private async Task<T> Cached<T>(string key, CancellationToken ct, Func<Task<T>> load)
    {
        if (cache.TryGetValue(key, out T? hit)) return hit!;
        T value;
        try { value = await load(); }
        // A field of an unexpected type (GetString, GetInt32) is a bad answer too, not a 500.
        catch (Exception e) when (e is HttpRequestException or InvalidOperationException or FormatException || (e is TaskCanceledException && !ct.IsCancellationRequested))
        {
            throw new CatalogUnavailableException("Open Library does not answer.", e);
        }
        cache.Set(key, value, CacheFor);
        return value;
    }

    /// <summary>The parsed answer; null for a 404. Any other failure throws.</summary>
    private async Task<JsonDocument?> GetJsonAsync(string url, CancellationToken ct)
    {
        using var response = await http.GetAsync(url, ct);
        if (response.StatusCode == HttpStatusCode.NotFound) return null;
        response.EnsureSuccessStatusCode();
        await using var body = await response.Content.ReadAsStreamAsync(ct);
        try { return await JsonDocument.ParseAsync(body, cancellationToken: ct); }
        catch (JsonException e) { throw new HttpRequestException("Open Library answered no JSON.", e); }
    }

    private static IEnumerable<JsonElement> Array(JsonElement e, string name) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var a) && a.ValueKind == JsonValueKind.Array ? a.EnumerateArray() : [];

    private static string? Str(JsonElement e, string name) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    private static int? Int(JsonElement e, string name) =>
        e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var i) ? i : null;

    /// <summary>The year of a free-text date such as "1965" or "August 1, 1965".</summary>
    private static int? Year(string? date) =>
        date is null ? null : date.Split([' ', ',', '-', '/'], StringSplitOptions.RemoveEmptyEntries).Select(p => int.TryParse(p, out var y) && p.Length == 4 ? y : (int?)null).FirstOrDefault(y => y is not null);
}

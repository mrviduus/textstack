using System.Collections.Concurrent;
using System.Net;
using System.Text.RegularExpressions;

namespace Api.Services;

/// <summary>
/// The images of a saved article, put into its file (owner decision 2026-12-17): each <c>&lt;img src="https://…"&gt;</c>
/// becomes a <c>data:</c> image, as an EPUB keeps its images in its own file. The reading screen shows only what is in
/// the file, so this is how an article's images show, offline too. The server keeps no image apart from the file.
/// <para>The URLs come from a stranger's page, so the fetch is SSRF-guarded: the handler of
/// <see cref="ClientMetadataFetcher"/> (public addresses only, checked at connect for every hop; up to 5 redirects, never
/// down to http; no proxy), https only.</para>
/// <para>An image that does not come (an error, too large, not a raster image, over the article's total) keeps
/// its URL: the reading screen shows it as a link to its site (clip.mjs).</para>
/// </summary>
public sealed class ClipImages(HttpClient http, ILogger<ClipImages> log)
{
    // Limits against abuse, not against an article (the owner, 2026-12-17: a long lesson with many diagrams must come
    // whole). The 3Blue1Brown Bayes lesson: 33 images, 7 MB, the largest 0.8 MB.
    public const int MaxImageBytes = 10 * 1024 * 1024;
    public const int MaxTotalBytes = 50 * 1024 * 1024;
    public const int MaxImages = 200;
    /// <summary>All the fetches of one article: a slow site never holds the save longer.</summary>
    internal static readonly TimeSpan Budget = TimeSpan.FromSeconds(60);

    // ARM64: a compiled Regex, never [GeneratedRegex] (CLAUDE.md).
    private static readonly Regex ImgSrc = new(
        """(<img\b[^>]*?\bsrc\s*=\s*)(["'])(https://[^"'\s<>]+)\2""", RegexOptions.Compiled | RegexOptions.IgnoreCase);

    /// <summary>Raster images only: an SVG is a document, not a picture.</summary>
    private static readonly HashSet<string> Types = new(StringComparer.OrdinalIgnoreCase)
        { "image/png", "image/jpeg", "image/gif", "image/webp", "image/avif" };

    /// <summary><paramref name="html"/> with its https images as <c>data:</c> URIs, in the order of the page, within the limits.</summary>
    public async Task<string> EmbedAsync(string html, CancellationToken ct)
    {
        var urls = ImgSrc.Matches(html).Select(m => m.Groups[3].Value).Distinct().Take(MaxImages).ToList();
        if (urls.Count == 0) return html;

        using var budget = CancellationTokenSource.CreateLinkedTokenSource(ct);
        budget.CancelAfter(Budget);
        var fetched = new ConcurrentDictionary<string, (string Type, byte[] Bytes)>();
        try
        {
            await Parallel.ForEachAsync(urls, new ParallelOptions { MaxDegreeOfParallelism = 6, CancellationToken = budget.Token },
                async (url, token) => { if (await FetchAsync(url, token) is { } image) fetched[url] = image; });
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            log.LogInformation("Clip images: the time budget ended with {Fetched} of {Count}", fetched.Count, urls.Count);
        }

        // The article's total, in the order of the page: the first images come, the rest stay links.
        var data = new Dictionary<string, string>();
        long total = 0;
        foreach (var url in urls)
        {
            if (!fetched.TryGetValue(url, out var image)) continue;
            if (total + image.Bytes.Length > MaxTotalBytes) break;
            total += image.Bytes.Length;
            data[url] = $"data:{image.Type};base64,{Convert.ToBase64String(image.Bytes)}";
        }
        return data.Count == 0 ? html : ImgSrc.Replace(html, m =>
            data.TryGetValue(m.Groups[3].Value, out var uri) ? $"{m.Groups[1].Value}{m.Groups[2].Value}{uri}{m.Groups[2].Value}" : m.Value);
    }

    private async Task<(string Type, byte[] Bytes)?> FetchAsync(string raw, CancellationToken ct)
    {
        // The page's attribute is HTML: &amp; in a query is & in the URL.
        if (!Uri.TryCreate(WebUtility.HtmlDecode(raw), UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps
            || uri.UserInfo.Length > 0
            || (IPAddress.TryParse(uri.IdnHost.Trim('[', ']'), out var literal) && !ClientMetadataFetcher.IsPublicAddress(literal)))
            return null;
        try
        {
            using var response = await http.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead, ct);
            var type = response.Content.Headers.ContentType?.MediaType;
            if (response.StatusCode != HttpStatusCode.OK || type is null || !Types.Contains(type)
                || response.Content.Headers.ContentLength > MaxImageBytes)
                return null;
            await using var stream = await response.Content.ReadAsStreamAsync(ct);
            // Grows with the image (most are well under the cap): never 10 MB held for a small one.
            using var bytes = new MemoryStream();
            var chunk = new byte[81920];
            int n;
            while ((n = await stream.ReadAsync(chunk, ct)) > 0)
            {
                bytes.Write(chunk, 0, n);
                if (bytes.Length > MaxImageBytes) return null;
            }
            return bytes.Length == 0 ? null : (type.ToLowerInvariant(), bytes.ToArray());
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException && !ct.IsCancellationRequested)
        {
            return null;
        }
    }
}

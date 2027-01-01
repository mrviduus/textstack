using System.Net;
using Api.Extensions;
using Application.Library;
using Application.Sync;
using Contracts.Library;
using Microsoft.Net.Http.Headers;

namespace Api.Endpoints;

/// <summary>
/// What a book link opens (ADR-042): no sign-in, by the key only. The key is in the query, which the access log of nginx
/// leaves out. The owner gets the key under <c>/me/v2</c> (<see cref="FriendsEndpoints"/>).
/// </summary>
public static class BookLinkEndpoints
{
    public static void MapBookLinkEndpoints(this WebApplication app)
    {
        var links = app.MapGroup("/shared-book").WithTags("Library").RequireRateLimiting("public-profile")
            .AddEndpointFilter((context, next) =>
            {
                context.HttpContext.Response.Headers["X-Robots-Tag"] = "noindex";
                context.HttpContext.Response.Headers.CacheControl = "no-store";
                return next(context);
            });

        links.MapGet("", async (BookLinkService s, string? k, CancellationToken ct) =>
            SyncEndpoints.Write(await s.FindAsync(k, ct) is { } book ? SyncResult.Ok(book) : SyncResult.NotFound));
        links.MapGet("/cover", (HttpContext h, BookLinkService s, string? k, CancellationToken ct) =>
            SyncEndpoints.SendBytes(h, s.GetCoverAsync(k, ct)));
        links.MapGet("/file", async (HttpContext h, BookLinkService s, string? k, CancellationToken ct) =>
        {
            if (await s.FindAsync(k, ct) is not { } book) return SyncEndpoints.Write(SyncResult.NotFound);
            var name = new ContentDispositionHeaderValue("attachment");
            name.SetHttpFileName(book.FileName);
            h.Response.Headers.ContentDisposition = name.ToString();
            return await SyncEndpoints.SendBytes(h, s.ReadAsync(k, ct));
        });
        // nginx maps /b onto it: the address that a reader sends.
        links.MapGet("/page", async (BookLinkService s, IConfiguration config, string? k, string? v, CancellationToken ct) =>
            Results.Content(Page(PublicSite.BaseUrl(config), k, v, await s.FindAsync(k, ct)), "text/html; charset=utf-8"));
    }

    private const int MaxPreviewText = 300;

    /// <summary>
    /// The link preview of a chat: who sent the book, the cover, the title, the author and the description, and nothing of
    /// TextStack. Telegram shows <c>og:site_name</c> as the line over the title. The
    /// robot of a chat runs no script, so the web app cannot give it. A person goes on to the page of the app by
    /// <c>book-link.js</c>: the robot of Telegram follows a meta refresh, and then shows the preview of the app.
    /// <paramref name="version"/> goes on to the address of the cover: a chat keeps a picture by its address too.
    /// </summary>
    internal static string Page(string site, string? key, string? version, LinkedBookDto? book)
    {
        var k = Uri.EscapeDataString(key ?? "");
        var title = book is null ? "TextStack" : book.Author is { Length: > 0 } author ? $"{book.Title} — {author}" : book.Title;
        var text = string.Join(' ', (book?.Description ?? "").Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
        if (text.Length > MaxPreviewText) text = text[..(text.LastIndexOf(' ', MaxPreviewText) is > 0 and var end ? end : MaxPreviewText)] + "…";
        string Meta(string name, string value) => $"<meta property=\"{name}\" content=\"{WebUtility.HtmlEncode(value)}\">\n";
        return $"""
            <!doctype html>
            <html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
            <title>{WebUtility.HtmlEncode(title)}</title>
            <meta name="robots" content="noindex"><meta name="referrer" content="no-referrer">
            {Meta("og:type", "book")}{(book?.SenderName is { } sender ? Meta("og:site_name", $"{sender} shared a book with you") : "")}{Meta("og:title", title)}{(text.Length > 0 ? Meta("og:description", text) : "")}{(book is { HasCover: true }
                ? Meta("og:image", $"{site}/api/shared-book/cover?k={k}{(version is { Length: > 0 } ? $"&v={Uri.EscapeDataString(version)}" : "")}") + "<meta name=\"twitter:card\" content=\"summary_large_image\">\n" : "")}<script src="/book-link.js"></script>
            </head><body><a href="/en/shared/#{k}">{WebUtility.HtmlEncode(title)}</a></body></html>
            """;
    }
}

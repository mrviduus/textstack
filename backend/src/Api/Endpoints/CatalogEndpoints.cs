using Api.Extensions;
using Api.Services;
using Api.Sync;
using Application.Catalog;
using Application.Identity;
using Application.Sync;
using Contracts.Catalog;
using Contracts.Sync;

namespace Api.Endpoints;

/// <summary>
/// Open Library search, the book card, and the reader's "Want to read" list (#1752), under <c>/me/v2</c> behind
/// <see cref="SyncGate"/>. Every session may use them, a guest too.
/// </summary>
public static class CatalogEndpoints
{
    public const string CatalogUnavailable = "catalog_unavailable";

    public static void MapCatalogEndpoints(this WebApplication app)
    {
        var v2 = app.MapGroup("/me/v2").WithTags("Catalog").AddEndpointFilter<SyncGate>();

        v2.MapGet("/catalog/search", (OpenLibraryCatalog catalog, string? q, CancellationToken ct) =>
        {
            var query = q?.Trim();
            if (string.IsNullOrEmpty(query) || query.Length > OpenLibraryCatalog.MaxQuery)
                return Task.FromResult(Write(SyncResult.Invalid("q", $"q is 1 to {OpenLibraryCatalog.MaxQuery} characters.")));
            return Ask(async () => Results.Ok(await catalog.SearchAsync(query, ct)), ct);
        }).RequireRateLimiting("catalog");

        v2.MapGet("/catalog/works/{workKey}", (OpenLibraryCatalog catalog, string workKey, CancellationToken ct) =>
            WishlistService.WorkKeyPattern.IsMatch(workKey)
                ? Ask(async () => await catalog.GetWorkAsync(workKey, ct) is { } work ? Results.Ok(work) : Write(SyncResult.NotFound), ct)
                : Task.FromResult(Write(SyncResult.Invalid("workKey", "workKey is an Open Library work key, as OL893415W."))))
            .RequireRateLimiting("catalog");

        v2.MapGet("/wishlist", async (HttpContext h, IAuthService a, WishlistService s, CancellationToken ct) =>
            Write(await s.ListAsync(User(h, a), ct)));
        v2.MapPut("/wishlist/{id:guid}", async (HttpContext h, IAuthService a, WishlistService s, Guid id, WishlistItemRequest body, CancellationToken ct) =>
            Write(await s.AddAsync(User(h, a), id, body, ct))).RequireRateLimiting("assistant-write"); // an MCP add_to_want_to_read
        v2.MapDelete("/wishlist/{id:guid}", async (HttpContext h, IAuthService a, WishlistService s, Guid id, CancellationToken ct) =>
            Write(await s.RemoveAsync(User(h, a), id, ct)));
    }

    /// <summary>A failure of Open Library (an error, no answer in time) is a 502 the app can name; the reader's own cancel is not.</summary>
    private static async Task<IResult> Ask(Func<Task<IResult>> call, CancellationToken ct)
    {
        try { return await call(); }
        catch (Exception e) when (e is HttpRequestException || (e is TaskCanceledException && !ct.IsCancellationRequested))
        {
            return Results.Json(new SyncError(CatalogUnavailable, "Open Library does not answer. Try again later."), statusCode: StatusCodes.Status502BadGateway);
        }
    }

    // PathGates and SyncGate resolved it already.
    private static Guid User(HttpContext http, IAuthService auth) => http.GetUserId(auth)!.Value;

    private static IResult Write(SyncResult result) =>
        result.Status == StatusCodes.Status204NoContent ? Results.NoContent() : Results.Json(result.Body, statusCode: result.Status);
}

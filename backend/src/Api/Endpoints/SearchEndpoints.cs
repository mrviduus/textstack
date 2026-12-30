using Api.Sync;
using Application.Sync;
using Api.Extensions;
using Api.Middleware;
using Application.Identity;
using Contracts.Catalog;
using Contracts.Sync;
using Domain.Identity;
using TextStack.Search.Application;
using TextStack.Search.Domain;
using TextStack.Search.Ports;

namespace Api.Endpoints;

/// <summary>
/// The search module over HTTP (#1874): the catalog search and the book card (#1752), under <c>/me/v2</c> behind
/// <see cref="SyncGate"/>. Every session may use them, a guest too. The endpoints only map: the rules are the module's.
/// </summary>
public static class SearchEndpoints
{
    public const string CatalogUnavailable = "catalog_unavailable";

    public static void MapSearchEndpoints(this WebApplication app)
    {
        var v2 = app.MapGroup("/me/v2").WithTags("Search").AddEndpointFilter<SyncGate>();

        v2.MapGet("/catalog/search", (ICatalogSource catalog, string? q, CancellationToken ct) =>
            SearchQuery.From(q) is { } query
                ? Ask(async () => Results.Ok(new CatalogSearchDto([.. (await catalog.SearchAsync(query, ct)).Select(ToDto)])))
                : Task.FromResult(Invalid("q", SearchQuery.Rule)))
            .RequireRateLimiting("catalog");

        v2.MapGet("/catalog/works/{workKey}", (ICatalogSource catalog, string workKey, CancellationToken ct) =>
            WorkKey.IsValid(workKey)
                ? Ask(async () => await catalog.GetWorkAsync(workKey, ct) is { } w
                    ? Results.Ok(new CatalogWorkDto(w.Book.WorkKey, w.Book.Title, w.Book.Author, w.Book.CoverId, w.Book.FirstPublishYear, w.Description))
                    : Results.Json(SyncResult.NotFound.Body, statusCode: SyncResult.NotFound.Status))
                : Task.FromResult(Invalid("workKey", WorkKey.Rule)))
            .RequireRateLimiting("catalog");

        // #1876: the suggestions while the reader types, two groups asked apart (the slow one never holds the other).
        v2.MapGet("/catalog/suggest/readers", async (HttpContext h, IAuthService a, SuggestService s, string? q, CancellationToken ct) =>
        {
            if (SearchQuery.From(q) is not { } query) return Invalid("q", SearchQuery.Rule);
            // A guest has no friends and shows on no card: no readers' books (an empty group, not 403).
            var account = h.Items[AccountGuard.AccountItemKey] as UserAccount;
            var books = await s.ReaderBooksAsync(h.GetUserId(a)!.Value, account is not { IsGuest: false }, query, ct);
            return Results.Ok(new ReaderBooksDto([.. books.Select(b => new ReaderBookDto(b.Title, b.Author, b.Readers, b.Friends))]));
        }).RejectOAuthTokens().RequireRateLimiting("suggest"); // other readers' books: as the friends routes

        v2.MapGet("/catalog/suggest/catalog", (SuggestService s, string? q, CancellationToken ct) =>
            SearchQuery.From(q) is { } query
                ? Ask(async () => Results.Ok(new CatalogSearchDto([.. (await s.CatalogAsync(query, ct)).Select(ToDto)])))
                : Task.FromResult(Invalid("q", SearchQuery.Rule)))
            // Open Library's own guard, as the full search: a loop stops here, not at Open Library.
            .RequireRateLimiting("catalog");
    }

    private static CatalogBookDto ToDto(CatalogBook b) => new(b.WorkKey, b.Title, b.Author, b.CoverId, b.FirstPublishYear);

    /// <summary>A catalog that does not answer is a 502 the app can name.</summary>
    private static async Task<IResult> Ask(Func<Task<IResult>> call)
    {
        try { return await call(); }
        catch (CatalogUnavailableException)
        {
            return Results.Json(new SyncError(CatalogUnavailable, "Open Library does not answer. Try again later."), statusCode: StatusCodes.Status502BadGateway);
        }
    }

    private static IResult Invalid(string field, string message)
    {
        var r = SyncResult.Invalid(field, message);
        return Results.Json(r.Body, statusCode: r.Status);
    }
}

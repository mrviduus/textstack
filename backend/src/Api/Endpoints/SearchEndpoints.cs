using Api.Sync;
using Application.Sync;
using Contracts.Catalog;
using Contracts.Sync;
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
                    ? Results.Ok(new CatalogWorkDto(w.WorkKey, w.Title, w.Author, w.CoverId, w.FirstPublishYear, w.Description))
                    : Results.Json(SyncResult.NotFound.Body, statusCode: SyncResult.NotFound.Status))
                : Task.FromResult(Invalid("workKey", WorkKey.Rule)))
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

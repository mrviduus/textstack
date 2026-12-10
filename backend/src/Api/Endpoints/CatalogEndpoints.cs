using Api.Extensions;
using Api.Sync;
using Application.Catalog;
using Application.Identity;
using Application.Sync;
using Contracts.Catalog;
using Contracts.Sync;

namespace Api.Endpoints;

/// <summary>
/// The reader's "Want to read" list (#1752), under <c>/me/v2</c> behind <see cref="SyncGate"/>. Every session may use
/// it, a guest too. The catalog search and the book card are the search module's (<see cref="SearchEndpoints"/>).
/// </summary>
public static class CatalogEndpoints
{
    public static void MapCatalogEndpoints(this WebApplication app)
    {
        var v2 = app.MapGroup("/me/v2").WithTags("Catalog").AddEndpointFilter<SyncGate>();

        v2.MapGet("/wishlist", async (HttpContext h, IAuthService a, WishlistService s, CancellationToken ct) =>
            Write(await s.ListAsync(User(h, a), ct)));
        v2.MapPut("/wishlist/{id:guid}", async (HttpContext h, IAuthService a, WishlistService s, Guid id, WishlistItemRequest body, CancellationToken ct) =>
            Write(await s.AddAsync(User(h, a), id, body, ct))).RequireRateLimiting("assistant-write"); // an MCP add_to_want_to_read
        v2.MapDelete("/wishlist/{id:guid}", async (HttpContext h, IAuthService a, WishlistService s, Guid id, CancellationToken ct) =>
            Write(await s.RemoveAsync(User(h, a), id, ct)));
    }

    // PathGates and SyncGate resolved it already.
    private static Guid User(HttpContext http, IAuthService auth) => http.GetUserId(auth)!.Value;

    private static IResult Write(SyncResult result) =>
        result.Status == StatusCodes.Status204NoContent ? Results.NoContent() : Results.Json(result.Body, statusCode: result.Status);
}

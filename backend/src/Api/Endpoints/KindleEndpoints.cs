using Api.Extensions;
using Api.Middleware;
using Api.Sync;
using Application.Identity;
using Application.Library;
using Application.Sync;
using Contracts.Kindle;
using Domain.Identity;

namespace Api.Endpoints;

/// <summary>
/// Send to Kindle (#2018): the reader's Kindle address under <c>/me/kindle</c>, and the send of a book's current
/// file under <c>/me/v2</c>. Only an account: a guest gets 403 <c>account_required</c>.
/// </summary>
public static class KindleEndpoints
{
    public static void MapKindleEndpoints(this WebApplication app)
    {
        var me = app.MapGroup("/me/kindle").WithTags("Kindle").RejectOAuthTokens().AddEndpointFilter(AccountOnly);

        me.MapGet("", async (HttpContext h, IUserRepository users, CancellationToken ct) =>
            Results.Ok(new KindleAddressDto(await users.GetKindleAddressAsync(Account(h).Id, ct))));

        me.MapPut("", async (HttpContext h, IUserRepository users, KindleAddressDto body, CancellationToken ct) =>
        {
            if (SendToKindleService.NormalizeAddress(body.Address) is not { } address)
                return Write(SendToKindleService.Error(StatusCodes.Status400BadRequest, SendToKindleService.AddressInvalid));
            await users.SetKindleAddressAsync(Account(h).Id, address, ct);
            return Results.Ok(new KindleAddressDto(address));
        });

        me.MapDelete("", async (HttpContext h, IUserRepository users, CancellationToken ct) =>
        {
            await users.SetKindleAddressAsync(Account(h).Id, null, ct);
            return Results.NoContent();
        });

        app.MapGroup("/me/v2").WithTags("Kindle").AddEndpointFilter<SyncGate>()
            .MapPost("/books/{bookId:guid}/send-to-kindle", async (HttpContext h, SendToKindleService s, Guid bookId, CancellationToken ct) =>
                Write(await s.SendAsync(Account(h).Id, bookId, ct)))
            .AddEndpointFilter(AccountOnly)
            // The reader sends, not a connected assistant: an OAuth token is refused, as on /me/kindle.
            .RejectOAuthTokens()
            .RequireRateLimiting("send-to-kindle");
    }

    /// <summary>The next step for an account; 403 <c>account_required</c> for a guest.</summary>
    public static ValueTask<object?> AccountOnly(EndpointFilterInvocationContext context, EndpointFilterDelegate next) =>
        context.HttpContext.Items[AccountGuard.AccountItemKey] is UserAccount { IsGuest: false }
            ? next(context)
            : ValueTask.FromResult<object?>(Write(SyncResult.AccountRequired));

    private static UserAccount Account(HttpContext h) => (UserAccount)h.Items[AccountGuard.AccountItemKey]!;

    private static IResult Write(SyncResult result) =>
        result.Body is null ? Results.StatusCode(result.Status) : Results.Json(result.Body, statusCode: result.Status);
}

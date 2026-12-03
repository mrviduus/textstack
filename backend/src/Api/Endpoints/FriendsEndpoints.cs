using Api.Extensions;
using Api.Middleware;
using Api.Services;
using Api.Sync;
using Application.Friends;
using Application.Identity;
using Application.Sync;
using Contracts.Friends;
using Domain.Identity;

namespace Api.Endpoints;

/// <summary>
/// Readers on the book card, friend requests and friends (#1758), under <c>/me/v2</c> behind <see cref="SyncGate"/>.
/// Only an account: a guest gets 403 <c>account_required</c>.
/// </summary>
public static class FriendsEndpoints
{
    public static void MapFriendsEndpoints(this WebApplication app)
    {
        var v2 = app.MapGroup("/me/v2").WithTags("Friends").AddEndpointFilter<SyncGate>()
            .AddEndpointFilter((context, next) =>
                context.HttpContext.Items[AccountGuard.AccountItemKey] is UserAccount { IsGuest: false }
                    ? next(context)
                    : ValueTask.FromResult<object?>(Write(SyncResult.AccountRequired)));

        v2.MapGet("/friends", async (HttpContext h, IAuthService a, FriendService s, CancellationToken ct) =>
            Write(await s.ListAsync(User(h, a), ct)));
        v2.MapPut("/friends/discoverable", async (HttpContext h, IAuthService a, FriendService s, DiscoverableRequest body, CancellationToken ct) =>
            Write(await s.SetDiscoverableAsync(User(h, a), body, ct)));
        // An "author" query parameter is ignored: the match is on the title only.
        v2.MapGet("/catalog/works/{workKey}/readers", async (HttpContext h, IAuthService a, FriendService s, string workKey, string? title, CancellationToken ct) =>
            Write(await s.ReadersAsync(User(h, a), workKey, title, ct)))
            .RequireRateLimiting("catalog");
        v2.MapPut("/friend-requests/{id:guid}", RequestAsync).RequireRateLimiting("friend-requests");
        v2.MapPost("/friend-requests/{id:guid}/decide", async (HttpContext h, IAuthService a, FriendService s, Guid id, FriendDecisionRequest body, CancellationToken ct) =>
            Write(await s.DecideAsync(User(h, a), id, body, ct)));
    }

    /// <summary>A new request goes to the receiver's Telegram chat, when there is one (best effort, never throws).</summary>
    private static async Task<IResult> RequestAsync(HttpContext h, IAuthService a, FriendService s, TelegramBot bot,
        Guid id, FriendRequestRequest body, CancellationToken ct)
    {
        var result = await s.RequestAsync(User(h, a), id, body, ct);
        if (result.Status == StatusCodes.Status201Created && result.Body is FriendRequestDto created)
        {
            var from = (UserAccount)h.Items[AccountGuard.AccountItemKey]!;
            await bot.SendFriendRequestAsync(created.ToUserId, string.IsNullOrWhiteSpace(from.Name) ? "A reader" : from.Name, created.BookTitle, created.Id);
        }
        return Write(result);
    }

    // PathGates and SyncGate resolved it already.
    private static Guid User(HttpContext http, IAuthService auth) => http.GetUserId(auth)!.Value;

    private static IResult Write(SyncResult result) =>
        result.Status == StatusCodes.Status204NoContent ? Results.NoContent() : Results.Json(result.Body, statusCode: result.Status);
}

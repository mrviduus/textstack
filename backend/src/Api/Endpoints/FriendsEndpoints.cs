using Api.Extensions;
using Api.Middleware;
using Api.Services;
using Api.Sync;
using Application.Friends;
using Application.Identity;
using Application.Library;
using Application.Profiles;
using Application.Sync;
using Contracts.Friends;
using Domain.Identity;

namespace Api.Endpoints;

/// <summary>
/// Readers on the book card, friend requests and friends (#1758), "Who can read" a book (#1763), and a book on the public profile (ADR-041), under <c>/me/v2</c> behind <see cref="SyncGate"/>.
/// Only an account: a guest gets 403 <c>account_required</c>, and an assistant's credential 403 <c>insufficient_scope</c>:
/// only the reader makes friends, shares books and publishes them.
/// </summary>
public static class FriendsEndpoints
{
    public static void MapFriendsEndpoints(this WebApplication app)
    {
        var v2 = app.MapGroup("/me/v2").WithTags("Friends").RejectOAuthTokens().AddEndpointFilter<SyncGate>()
            .AddEndpointFilter((context, next) =>
                context.HttpContext.Items[AccountGuard.AccountItemKey] is UserAccount { IsGuest: false }
                    ? next(context)
                    : ValueTask.FromResult<object?>(Write(SyncResult.AccountRequired)));

        v2.MapGet("/friends", async (HttpContext h, IAuthService a, FriendService s, CancellationToken ct) =>
            Write(await s.ListAsync(User(h, a), ct)));
        v2.MapPut("/friends/discoverable", async (HttpContext h, IAuthService a, FriendService s, DiscoverableRequest body, CancellationToken ct) =>
            Write(await s.SetDiscoverableAsync(User(h, a), body, ct)));
        // The messages of TextStack (story 19) come with GET /friends, which the badge polls already.
        v2.MapPut("/messages/read", async (HttpContext h, IAuthService a, FriendService s, MessagesReadRequest body, CancellationToken ct) =>
            Write(await s.MarkMessagesReadAsync(User(h, a), body, ct)));
        // No rate limit: a reader can always end a friendship.
        v2.MapDelete("/friends/{friendUserId:guid}", async (HttpContext h, IAuthService a, FriendService s, Guid friendUserId, CancellationToken ct) =>
            Write(await s.RemoveAsync(User(h, a), friendUserId, ct)));
        // A block (ADR-036 section 8). No rate limit, for the same reason.
        v2.MapPut("/friends/{userId:guid}/block", async (HttpContext h, IAuthService a, FriendService s, Guid userId, CancellationToken ct) =>
            Write(await s.BlockAsync(User(h, a), userId, ct)));
        v2.MapDelete("/friends/{userId:guid}/block", async (HttpContext h, IAuthService a, FriendService s, Guid userId, CancellationToken ct) =>
            Write(await s.UnblockAsync(User(h, a), userId, ct)));
        v2.MapPost("/reports", async (HttpContext h, IAuthService a, ReportService s, ReportRequest body, CancellationToken ct) =>
            Write(await s.SendAsync(User(h, a), body, ct)))
            .RequireRateLimiting("reports");
        // The invite link (ADR-036): PUT gives the reader's code, made on the first call. DELETE stops the link.
        v2.MapPut("/friends/invite", async (HttpContext h, IAuthService a, IInviteRepository invites, CancellationToken ct) =>
            Write(await invites.GetOrCreateAsync(User(h, a), ct) is { } code ? SyncResult.Ok(new InviteDto(code)) : SyncResult.NotFound));
        v2.MapDelete("/friends/invite", async (HttpContext h, IAuthService a, IInviteRepository invites, CancellationToken ct) =>
        {
            await invites.TurnOffAsync(User(h, a), ct);
            return Results.NoContent();
        });
        // An "author" query parameter is ignored: the match is on the title only.
        v2.MapGet("/catalog/works/{workKey}/readers", async (HttpContext h, IAuthService a, FriendService s, string workKey, string? title, CancellationToken ct) =>
            Write(await s.ReadersAsync(User(h, a), workKey, title, ct)))
            .RequireRateLimiting("catalog");
        // #1876: the card of a readers' book that Open Library does not have: the readers by the title alone.
        v2.MapGet("/catalog/readers", async (HttpContext h, IAuthService a, FriendService s, string? title, CancellationToken ct) =>
            Write(await s.ReadersAsync(User(h, a), null, title, ct)))
            .RequireRateLimiting("catalog");
        // One call per page of search results.
        v2.MapPost("/catalog/readers/counts", async (HttpContext h, IAuthService a, FriendService s, ReaderCountsRequest body, CancellationToken ct) =>
            Write(await s.ReaderCountsAsync(User(h, a), body, ct)))
            .RequireRateLimiting("reader-counts");
        v2.MapPut("/friend-requests/{id:guid}", RequestAsync).RequireRateLimiting("friend-requests");
        v2.MapPut("/push-token", SetPushTokenAsync);
        v2.MapPost("/friend-requests/{id:guid}/decide", async (HttpContext h, IAuthService a, FriendService s, Guid id, FriendDecisionRequest body, CancellationToken ct) =>
            Write(await s.DecideAsync(User(h, a), id, body, ct)))
            .RequireRateLimiting("book-grants"); // an accept can share a book (#1798)

        // The public profile (ADR-041): the reader shows an own book on it, or takes it back.
        v2.MapPut("/books/{bookId:guid}/publication", async (HttpContext h, IAuthService a, ProfileService s, Guid bookId, CancellationToken ct) =>
            Write(await s.PublishAsync(User(h, a), bookId, ct)));
        v2.MapDelete("/books/{bookId:guid}/publication", async (HttpContext h, IAuthService a, ProfileService s, Guid bookId, CancellationToken ct) =>
            Write(await s.UnpublishAsync(User(h, a), bookId, ct)));

        // The link of an own book (ADR-042): anyone who has it can read and download the book.
        v2.MapGet("/books/{bookId:guid}/link", async (HttpContext h, IAuthService a, BookLinkService s, Guid bookId, CancellationToken ct) =>
            Write(await s.CreateAsync(User(h, a), bookId, ct)));

        // "Who can read" (#1763): the owner lets friends read a book; the readers of a shared book see each other.
        v2.MapGet("/books/{bookId:guid}/grants", async (HttpContext h, IAuthService a, BookGrantService s, Guid bookId, CancellationToken ct) =>
            Write(await s.ListAsync(User(h, a), bookId, ct)));
        v2.MapPut("/books/{bookId:guid}/grants/{friendUserId:guid}", async (HttpContext h, IAuthService a, BookGrantService s, Guid bookId, Guid friendUserId, BookGrantRequest? body, CancellationToken ct) =>
            Write(await s.GrantAsync(User(h, a), bookId, friendUserId, body?.Mode, ct)))
            .RequireRateLimiting("book-grants");
        v2.MapDelete("/books/{bookId:guid}/grants/{friendUserId:guid}", async (HttpContext h, IAuthService a, BookGrantService s, Guid bookId, Guid friendUserId, CancellationToken ct) =>
            Write(await s.RevokeAsync(User(h, a), bookId, friendUserId, ct)))
            .RequireRateLimiting("book-grants");
        v2.MapGet("/books/{bookId:guid}/companions", async (HttpContext h, IAuthService a, BookGrantService s, Guid bookId, CancellationToken ct) =>
            Write(await s.CompanionsAsync(User(h, a), bookId, ct)));
        // "Read together" (ADR-036): the check runs on each read, and no cache keeps the owner's words after a revoke.
        v2.MapGet("/books/{bookId:guid}/shared-materials", async (HttpContext h, IAuthService a, BookGrantService s, Guid bookId, CancellationToken ct) =>
        {
            h.Response.Headers.CacheControl = "no-store";
            return Write(await s.MaterialsAsync(User(h, a), bookId, ct));
        });
    }

    /// <summary>
    /// A new request goes to the receiver's Telegram chat and to the receiver's Android devices, when there are any
    /// (best effort, never throws).
    /// </summary>
    private static async Task<IResult> RequestAsync(HttpContext h, IAuthService a, FriendService s, TelegramBot bot, PushSender push,
        Guid id, FriendRequestRequest body, CancellationToken ct)
    {
        var result = await s.RequestAsync(User(h, a), id, body, ct);
        if (result.Status == StatusCodes.Status201Created && result.Body is FriendRequestDto created)
        {
            var from = (UserAccount)h.Items[AccountGuard.AccountItemKey]!;
            var name = string.IsNullOrWhiteSpace(from.Name) ? "A reader" : from.Name;
            await Task.WhenAll(
                bot.SendFriendRequestAsync(created.ToUserId, name, created.BookTitle, created.Id),
                push.SendFriendRequestAsync(created.ToUserId, name, created.BookTitle, created.Id));
        }
        return Write(result);
    }

    /// <summary>
    /// The Android app stores its push token on its own sign-in (#1796). The refresh token names the sign-in: the
    /// access token does not. 404 when that sign-in is not live (a refresh rotated it meanwhile: the app sends again).
    /// </summary>
    private static async Task<IResult> SetPushTokenAsync(HttpContext h, IAuthService a, ISessionTokenRepository sessions,
        PushTokenRequest body, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(body.Token) || body.Token.Length > PushTokenRequest.MaxTokenLength)
            return Write(SyncResult.Invalid("token", $"1 to {PushTokenRequest.MaxTokenLength} characters"));
        if (string.IsNullOrWhiteSpace(body.RefreshToken))
            return Write(SyncResult.Invalid("refreshToken", "required"));
        return await sessions.SetPushTokenAsync(User(h, a), DeviceCodes.HashToken(body.RefreshToken), body.Token, ct)
            ? Results.NoContent()
            : Write(SyncResult.NotFound);
    }

    // PathGates and SyncGate resolved it already.
    private static Guid User(HttpContext http, IAuthService auth) => http.GetUserId(auth)!.Value;

    private static IResult Write(SyncResult result) =>
        result.Status == StatusCodes.Status204NoContent ? Results.NoContent() : Results.Json(result.Body, statusCode: result.Status);
}

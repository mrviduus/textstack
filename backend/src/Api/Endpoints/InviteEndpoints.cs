using Application.Friends;
using Application.Sync;
using Contracts.Friends;

namespace Api.Endpoints;

/// <summary>
/// Who an invite link is from (ADR-036): no sign-in, by the code only. The code is in the query, which the access log
/// of nginx leaves out. A reader makes the link, and answers one, under <c>/me/v2</c> (<see cref="FriendsEndpoints"/>).
/// </summary>
public static class InviteEndpoints
{
    public static void MapInviteEndpoints(this WebApplication app) =>
        app.MapGet("/invite", async (HttpContext h, IInviteRepository invites, Guid code, CancellationToken ct) =>
        {
            h.Response.Headers["X-Robots-Tag"] = "noindex";
            h.Response.Headers.CacheControl = "no-store";
            return SyncEndpoints.Write(await invites.FindAsync(code, ct) is { } from
                ? SyncResult.Ok(new FriendDto(from.UserId, from.Name, from.AvatarUrl))
                : SyncResult.NotFound);
        }).WithTags("Friends").RequireRateLimiting("public-profile");
}

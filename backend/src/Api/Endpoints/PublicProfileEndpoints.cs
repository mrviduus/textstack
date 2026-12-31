using Application.Profiles;

namespace Api.Endpoints;

/// <summary>
/// The public profile (ADR-041): no sign-in, by link only. No route lists the profiles, and no route here gives a book
/// file. A reader publishes a book under <c>/me/v2</c> (<see cref="FriendsEndpoints"/>).
/// </summary>
public static class PublicProfileEndpoints
{
    public static void MapPublicProfileEndpoints(this WebApplication app)
    {
        var profiles = app.MapGroup("/profiles/{userId:guid}").WithTags("Profiles").RequireRateLimiting("public-profile")
            .AddEndpointFilter((context, next) =>
            {
                // Search engines keep neither the answer nor the cover. A cover sets its own cache time.
                context.HttpContext.Response.Headers["X-Robots-Tag"] = "noindex";
                context.HttpContext.Response.Headers.CacheControl = "no-store";
                return next(context);
            });

        profiles.MapGet("", async (ProfileService s, Guid userId, CancellationToken ct) =>
            SyncEndpoints.Write(await s.GetAsync(userId, ct)));
        profiles.MapGet("/books/{bookId:guid}/cover", (HttpContext h, ProfileService s, Guid userId, Guid bookId, CancellationToken ct) =>
            SyncEndpoints.SendBytes(h, s.GetCoverAsync(userId, bookId, ct)));
    }
}

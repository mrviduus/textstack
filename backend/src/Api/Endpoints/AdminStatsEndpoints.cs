using Application.Admin;

namespace Api.Endpoints;

/// <summary>The owner's numbers for marketing. <c>AdminAuthMiddleware</c> guards every <c>/admin</c> route but <c>/admin/auth</c>.</summary>
public static class AdminStatsEndpoints
{
    public static void MapAdminStatsEndpoints(this WebApplication app) =>
        app.MapGet("/admin/stats", async (IAdminStatsRepository stats, CancellationToken ct) => Results.Ok(await stats.GetAsync(ct)))
            .WithTags("Admin").WithName("GetAdminStats");
}

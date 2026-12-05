using Api.Middleware;
using Api.Services;
using Api.Sync;
using Application.Sync;
using Contracts.Feedback;
using Contracts.Sync;
using Domain.Identity;

namespace Api.Endpoints;

/// <summary>
/// <c>POST /me/v2/feedback</c> (#1790): a reader's feedback becomes a GitHub issue. The app and the MCP tool
/// <c>send_feedback</c> call it. Only an account (a guest gets 403 <c>account_required</c>), 10 a day.
/// </summary>
public static class FeedbackEndpoints
{
    public const string FeedbackUnavailable = "feedback_unavailable";

    public static void MapFeedbackEndpoints(this WebApplication app)
    {
        app.MapGroup("/me/v2").WithTags("Feedback").AddEndpointFilter<SyncGate>()
            .MapPost("/feedback", SendAsync)
            .AddEndpointFilter((context, next) =>
                context.HttpContext.Items[AccountGuard.AccountItemKey] is UserAccount { IsGuest: false }
                    ? next(context)
                    : ValueTask.FromResult<object?>(Write(SyncResult.AccountRequired)))
            .RequireRateLimiting("feedback");
    }

    /// <summary>
    /// 201 with the issue. 503 when the server has no GitHub token; 502 when GitHub refuses or does not answer.
    /// The app then keeps the text, and the reader sends it again.
    /// </summary>
    private static async Task<IResult> SendAsync(FeedbackSettings settings, GitHubIssues github, FeedbackRequest body,
        ILogger<GitHubIssues> logger, CancellationToken ct)
    {
        var text = body.Text?.Trim();
        if (string.IsNullOrEmpty(text) || text.Length > FeedbackRequest.MaxText)
            return Write(SyncResult.Invalid("text", $"1 to {FeedbackRequest.MaxText} characters"));
        if (body.App?.Length > FeedbackRequest.MaxApp)
            return Write(SyncResult.Invalid("app", $"at most {FeedbackRequest.MaxApp} characters"));
        if (!settings.CanSend)
            return Results.Json(new SyncError(FeedbackUnavailable, "Feedback is off on this server."), statusCode: StatusCodes.Status503ServiceUnavailable);
        try
        {
            var (number, url) = await github.CreateAsync(text, body.App, ct);
            return Results.Json(new FeedbackDto(number, url), statusCode: StatusCodes.Status201Created);
        }
        catch (Exception e) when (e is HttpRequestException || (e is TaskCanceledException && !ct.IsCancellationRequested))
        {
            // The status, or the cause (a refused connection, a timeout): never the message, which can hold the URL.
            logger.LogWarning("GitHub did not create the feedback issue ({Error}, {Status}, {Cause})",
                e.GetType().Name, (e as HttpRequestException)?.StatusCode, (e as HttpRequestException)?.HttpRequestError);
            return Results.Json(new SyncError(FeedbackUnavailable, "GitHub does not answer. Try again later."), statusCode: StatusCodes.Status502BadGateway);
        }
    }

    private static IResult Write(SyncResult result) => Results.Json(result.Body, statusCode: result.Status);
}

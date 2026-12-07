namespace Contracts.Feedback;

/// <summary>
/// Feedback from a reader (#1790). <c>App</c> names where it comes from, for example "android 1.2.0 (121)",
/// "web" or "assistant". The server makes a GitHub issue in a private repository from it.
/// </summary>
public sealed record FeedbackRequest(string? Text, string? App)
{
    public const int MaxText = 5000;
    public const int MaxApp = 100;
}

/// <summary>The GitHub issue that the feedback became.</summary>
public sealed record FeedbackDto(int Number, string Url);

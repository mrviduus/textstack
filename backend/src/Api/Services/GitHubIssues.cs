using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json.Serialization;

namespace Api.Services;

/// <summary>
/// Where feedback goes (#1790). No token: no feedback (503). The token needs only "Issues: write" on one repository.
/// </summary>
public sealed record FeedbackSettings(string? Token, string Repo)
{
    public bool CanSend => !string.IsNullOrWhiteSpace(Token);
}

/// <summary>
/// Makes a GitHub issue from a reader's feedback (#1790). Issues are public: the issue gets the text and the app, and
/// "From an account". It never gets the email, the name or the account id.
/// </summary>
public sealed class GitHubIssues(HttpClient http, FeedbackSettings settings)
{
    public static readonly Uri BaseAddress = new("https://api.github.com/");
    public const string Label = "feedback";
    private const int MaxTitle = 80;

    /// <summary>The new issue. Throws <see cref="HttpRequestException"/> when GitHub refuses it or does not answer.</summary>
    public async Task<(int Number, string Url)> CreateAsync(string text, string? app, CancellationToken ct)
    {
        var (title, body) = Issue(text, app);
        using var request = new HttpRequestMessage(HttpMethod.Post, $"repos/{settings.Repo}/issues")
        {
            Content = JsonContent.Create(new { title, body, labels = new[] { Label } }),
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", settings.Token);
        using var response = await http.SendAsync(request, ct);
        response.EnsureSuccessStatusCode();
        try
        {
            var created = await response.Content.ReadFromJsonAsync<Created>(ct)
                ?? throw new HttpRequestException("GitHub answered no issue");
            return (created.Number, created.Url);
        }
        catch (Exception e) when (e is System.Text.Json.JsonException or NotSupportedException)
        {
            throw new HttpRequestException("GitHub answered no issue", e);
        }
    }

    /// <summary>
    /// The title is the text's first line, cut to 80 characters. A zero-width space follows each "@" and "#", so a
    /// reader's "@someone" or "owner/repo#1" does not notify a GitHub user or mark another issue.
    /// </summary>
    public static (string Title, string Body) Issue(string text, string? app)
    {
        text = Defuse(text.Trim());
        var first = text.Split('\n', 2)[0].Trim();
        var cut = MaxTitle - 1;
        if (first.Length > MaxTitle && char.IsHighSurrogate(first[cut - 1])) cut--; // never half an emoji
        var title = "Feedback: " + (first.Length > MaxTitle ? first[..cut] + "…" : first);
        var from = string.IsNullOrWhiteSpace(app) ? "From an account." : $"From an account, in {Defuse(app.Trim())}.";
        return (title, $"{text}\n\n---\n{from}");
    }

    private static string Defuse(string text) => text.Replace("@", "@\u200b").Replace("#", "#\u200b");

    private sealed record Created([property: JsonPropertyName("number")] int Number, [property: JsonPropertyName("html_url")] string Url);
}

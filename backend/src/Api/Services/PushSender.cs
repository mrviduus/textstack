using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Application.Identity;
using Google.Apis.Auth.OAuth2;

namespace Api.Services;

/// <summary>
/// The Firebase project of the pushes and its service account. <c>Credential</c> null: no pushes.
/// </summary>
public sealed record PushSettings(string? ProjectId, ITokenAccess? Credential)
{
    public static readonly PushSettings Off = new(null, null);

    /// <summary>
    /// From the service-account JSON file in base64 (<c>FCM_SERVICE_ACCOUNT_JSON</c>); empty: off. A value that is
    /// not such a file throws, so the Api does not start: a wrong key fails at the deploy, not at the first push.
    /// </summary>
    public static PushSettings FromBase64(string? base64)
    {
        if (string.IsNullOrWhiteSpace(base64)) return Off;
        var json = Encoding.UTF8.GetString(Convert.FromBase64String(base64));
        var projectId = JsonDocument.Parse(json).RootElement.GetProperty("project_id").GetString();
        var credential = CredentialFactory.FromJson<ServiceAccountCredential>(json).ToGoogleCredential()
            .CreateScoped("https://www.googleapis.com/auth/firebase.messaging");
        return new(projectId, credential);
    }
}

/// <summary>
/// Pushes to the Android app through Firebase Cloud Messaging, HTTP v1 API (#1796). The tokens are on the reader
/// sessions (<c>identity.sessions.push_token</c>).
/// </summary>
public sealed class PushSender(HttpClient http, PushSettings settings, ISessionTokenRepository sessions, ILogger<PushSender> logger)
{
    public static readonly Uri BaseAddress = new("https://fcm.googleapis.com/");

    /// <summary>The Android notification channel of friend requests: the app makes it (slice 3b).</summary>
    public const string FriendRequestsChannel = "friend_requests";

    /// <summary>
    /// A new friend request goes to every device the receiver is signed in on. Best effort, as
    /// <see cref="TelegramBot.SendFriendRequestAsync"/>: the request is committed already, so a failure is logged,
    /// never thrown. FCM answers 404 <c>UNREGISTERED</c> for a token of an app that is gone from its device: that token is cleared.
    /// </summary>
    // ponytail: no outbox and no retry. A lost push is fine: the badge and the notice in the app still show the request.
    public async Task SendFriendRequestAsync(Guid toUserId, string fromName, string? bookTitle, Guid requestId)
    {
        if (settings is not { Credential: { } credential, ProjectId: { } projectId }) return;
        string access;
        IReadOnlyList<string> tokens;
        try
        {
            tokens = await sessions.GetPushTokensAsync(toUserId, CancellationToken.None);
            if (tokens.Count == 0) return;
            // The friend request waits for this: a slow Google must not hold it up.
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            access = await credential.GetAccessTokenForRequestAsync(cancellationToken: timeout.Token);
        }
        catch (Exception e) when (e is not OutOfMemoryException)
        {
            Log(e, requestId);
            return;
        }
        var text = bookTitle is null ? $"{fromName} wants to be friends." : $"{fromName} wants to read \"{bookTitle}\" together.";
        // In parallel, and each one on its own: one phone that fails does not stop the others.
        await Task.WhenAll(tokens.Select(async token =>
        {
            try
            {
                await SendAsync(projectId, access, token, text, requestId);
            }
            catch (Exception e) when (e is not OutOfMemoryException)
            {
                Log(e, requestId);
            }
        }));
    }

    private void Log(Exception e, Guid requestId)
    {
        if (e is HttpRequestException or TaskCanceledException or OperationCanceledException)
            logger.LogWarning("FCM send failed ({Error}) for friend request {RequestId}", e.GetType().Name, requestId);
        else
            logger.LogError(e, "FCM send failed for friend request {RequestId}", requestId);
    }

    private async Task SendAsync(string projectId, string access, string token, string text, Guid requestId)
    {
        var body = new
        {
            message = new
            {
                token,
                notification = new { title = "Friend request", body = text },
                data = new { type = "friend_request", requestId = requestId.ToString() },
                // High: a request is for the reader to see now. A normal push can wait while the phone is idle.
                android = new { priority = "high", notification = new { channel_id = FriendRequestsChannel } },
            },
        };
        using var request = new HttpRequestMessage(HttpMethod.Post, $"/v1/projects/{projectId}/messages:send")
        {
            Content = JsonContent.Create(body),
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", access);
        using var response = await http.SendAsync(request, CancellationToken.None);
        if (response.IsSuccessStatusCode) return;
        if (response.StatusCode == HttpStatusCode.NotFound && (await response.Content.ReadAsStringAsync()).Contains("\"UNREGISTERED\""))
            await sessions.ClearPushTokenAsync(token, CancellationToken.None);
        else
            logger.LogWarning("FCM answered {Status} for friend request {RequestId}", (int)response.StatusCode, requestId);
    }
}

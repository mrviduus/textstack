using System.Net.Http.Json;
using Application.Telegram;

namespace Api.Services;

/// <summary>
/// The calls TextStack makes to the Telegram Bot API (#1758). The token is part of the URL path, so the client has
/// no request logs, and the trace and Sentry scrubbers cut it (AddTextStackObservability, SentryScrubber).
/// </summary>
public sealed class TelegramBot(HttpClient http, TelegramSettings settings, ITelegramLinkRepository links, ILogger<TelegramBot> logger)
{
    public static readonly Uri BaseAddress = new("https://api.telegram.org/");

    /// <summary>
    /// Sends a new friend request to the receiver's linked chat, with the buttons Friends and Cancel. Best effort:
    /// the request is committed already, so a failure is logged, never thrown. No token or no chat: no message.
    /// It does not take the request's token: the 5 s client timeout bounds it.
    /// </summary>
    // ponytail: no outbox. When Telegram is down, the message is lost; the request in the app is the record.
    public async Task SendFriendRequestAsync(Guid toUserId, string fromName, string? bookTitle, Guid requestId)
    {
        if (!settings.CanSend) return;
        try
        {
            if (await links.GetChatAsync(toUserId, CancellationToken.None) is not { } chatId) return;
            await SendAsync(chatId, fromName, bookTitle, requestId);
        }
        catch (Exception e) when (e is not OutOfMemoryException)
        {
            LogFailure(e, $"friend request {requestId}");
        }
    }

    /// <summary>
    /// Tells the owner's chat (<see cref="TelegramSettings.AdminChatId"/>) who made an account and how (Google, email).
    /// The privacy policy says so (`privacy.thirdPartiesTelegram`). Best effort, as above.
    /// </summary>
    public async Task SendNewAccountAsync(string method, string? name, string email)
    {
        if (!settings.CanSend || settings.AdminChatId is not { } chatId) return;
        try
        {
            using var response = await http.PostAsJsonAsync($"/bot{settings.BotToken}/sendMessage",
                new { chat_id = chatId, text = $"New TextStack account ({method})\nName: {(string.IsNullOrWhiteSpace(name) ? "none" : name)}\nEmail: {email}" }, CancellationToken.None);
            if (!response.IsSuccessStatusCode)
                logger.LogWarning("Telegram sendMessage answered {Status} for a new account", (int)response.StatusCode);
        }
        catch (Exception e) when (e is not OutOfMemoryException)
        {
            LogFailure(e, "a new account");
        }
    }

    // The exception text can hold the URL, and so the token: log only its type. A network error or a timeout is
    // Telegram's (Warning); anything else is a bug in this code (Error: #1793 failed every send unseen).
    private void LogFailure(Exception e, string what)
    {
        if (e is HttpRequestException or TaskCanceledException)
            logger.LogWarning("Telegram sendMessage failed ({Error}) for {What}", e.GetType().Name, what);
        else
            logger.LogError("Telegram sendMessage failed ({Error}) for {What}", e.GetType().Name, what);
    }

    // As the profile says it (`profile.friends.acceptShares`, `acceptFriends`): an accept is a choice with an effect.
    private async Task SendAsync(long chatId, string fromName, string? bookTitle, Guid requestId)
    {
        var text = bookTitle is null
            ? $"{fromName} wants to be friends on TextStack.\n\nIf you accept, you are friends. None of your books is shared."
            : $"{fromName} wants to read \"{bookTitle}\" together on TextStack.\n\nIf you accept, you are friends, and {fromName} can read your copy of \"{bookTitle}\". You see each other's progress in it.";
        var body = new
        {
            chat_id = chatId,
            text,
            reply_markup = new
            {
                inline_keyboard = new[]
                {
                    new[] { new { text = "Accept", callback_data = TelegramLinks.FriendCallback(requestId, friends: true) } },
                    new[] { new { text = "Decline", callback_data = TelegramLinks.FriendCallback(requestId, friends: false) } },
                },
            },
        };
        // The leading "/": a token is "<digits>:<letters>", and "bot<digits>:…" reads as a URI scheme, also as a
        // UriKind.Relative Uri (#1793). Root-relative is right while BaseAddress has no path (api.telegram.org).
        using var response = await http.PostAsJsonAsync($"/bot{settings.BotToken}/sendMessage", body, CancellationToken.None);
        if (!response.IsSuccessStatusCode)
            logger.LogWarning("Telegram sendMessage answered {Status} for friend request {RequestId}", (int)response.StatusCode, requestId);
    }
}

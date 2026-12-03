using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Application.Telegram;

/// <summary>
/// The Telegram bot of TextStack (#1754). Both values come from the environment (<c>TELEGRAM_BOT_USERNAME</c>,
/// <c>TELEGRAM_WEBHOOK_SECRET</c>). Without them, TextStack has no Telegram: the Profile tab hides the row.
/// </summary>
public sealed record TelegramSettings(string? BotUsername, string? WebhookSecret)
{
    public bool Configured => !string.IsNullOrWhiteSpace(BotUsername) && !string.IsNullOrWhiteSpace(WebhookSecret);
}

/// <summary>The one-time code of a bot link: random, base64url (Telegram's start parameter allows A-Z a-z 0-9 _ -).</summary>
public static class TelegramLinks
{
    public static readonly TimeSpan CodeLifetime = TimeSpan.FromMinutes(10);

    /// <summary>32 random bytes: 43 characters, under Telegram's limit of 64.</summary>
    public static string NewCode() => Convert.ToBase64String(RandomNumberGenerator.GetBytes(32))
        .TrimEnd('=').Replace('+', '-').Replace('/', '_');

    /// <summary>The header of the update is the secret of <c>setWebhook</c>. A fixed-time compare: the time says nothing of the secret.</summary>
    public static bool SameSecret(string given, string expected) =>
        CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(given), Encoding.UTF8.GetBytes(expected));

    /// <summary>
    /// The chat and text of a text message in a private chat; null for any other update. Only a private chat: a link
    /// made in a group would send the reader's friend requests to the group.
    /// </summary>
    public static (long ChatId, string Text)? PrivateMessage(JsonElement update) =>
        update.ValueKind == JsonValueKind.Object
        && update.TryGetProperty("message", out var message) && message.ValueKind == JsonValueKind.Object
        && message.TryGetProperty("chat", out var chat) && chat.ValueKind == JsonValueKind.Object
        && chat.TryGetProperty("type", out var type) && type.ValueKind == JsonValueKind.String && type.GetString() == "private"
        && chat.TryGetProperty("id", out var id) && id.ValueKind == JsonValueKind.Number && id.TryGetInt64(out var chatId)
        && message.TryGetProperty("text", out var text) && text.ValueKind == JsonValueKind.String
            ? (chatId, text.GetString()!)
            : null;

    /// <summary>The code of a "/start &lt;code&gt;" message; null for any other text.</summary>
    public static string? StartCode(string? text) =>
        text is not null && text.StartsWith("/start ", StringComparison.Ordinal) && text[7..].Trim() is { Length: > 0 and <= 64 } code
            ? code
            : null;
}

/// <summary><c>telegram_links</c>: one row per account.</summary>
public interface ITelegramLinkRepository
{
    /// <summary>The chat of the account; null when the reader has not pressed Start.</summary>
    Task<long?> GetChatAsync(Guid userId, CancellationToken ct);

    /// <summary>Keeps a new code hash for the account. False for a guest or a user that is gone.</summary>
    Task<bool> StartLinkAsync(Guid userId, string codeHash, DateTimeOffset expiresAt, CancellationToken ct);

    /// <summary>The reader pressed Start: the code becomes the chat. Null for an unknown or old code.</summary>
    Task<Guid?> CompleteLinkAsync(string codeHash, long chatId, CancellationToken ct);

    Task UnlinkAsync(Guid userId, CancellationToken ct);
}

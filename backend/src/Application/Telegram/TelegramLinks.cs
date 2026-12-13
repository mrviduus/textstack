using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Application.Telegram;

/// <summary>
/// The Telegram bot of TextStack (#1754). The values come from the environment (<c>TELEGRAM_BOT_USERNAME</c>,
/// <c>TELEGRAM_WEBHOOK_SECRET</c>, <c>TELEGRAM_BOT_TOKEN</c>). Without the first two, TextStack has no Telegram: the
/// Profile tab hides the row. Without the token, the bot sends no friend requests (#1758). <c>TELEGRAM_ADMIN_CHAT_ID</c>
/// is the owner's chat: it gets a message for each new account. Without it, no such message.
/// </summary>
public sealed record TelegramSettings(string? BotUsername, string? WebhookSecret, string? BotToken = null, long? AdminChatId = null)
{
    public bool Configured => !string.IsNullOrWhiteSpace(BotUsername) && !string.IsNullOrWhiteSpace(WebhookSecret);

    public bool CanSend => Configured && !string.IsNullOrWhiteSpace(BotToken);
}

/// <summary>A tap on a button of a friend request (#1758): the chat and message of the button, the request, the decision.</summary>
public sealed record FriendRequestTap(long ChatId, long MessageId, Guid RequestId, bool Friends);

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

    /// <summary>The <c>callback_data</c> of a button of a friend request: <c>fr:&lt;id&gt;:friends</c> or <c>fr:&lt;id&gt;:cancel</c> (under Telegram's 64 bytes).</summary>
    public static string FriendCallback(Guid requestId, bool friends) => $"fr:{requestId:D}:{(friends ? "friends" : "cancel")}";

    /// <summary>
    /// A tap on a friend request button, in a private chat; null for any other update. The chat is the one the
    /// message went to: the caller still checks that it is the receiver's linked chat.
    /// </summary>
    public static FriendRequestTap? FriendRequestCallback(JsonElement update)
    {
        if (update.ValueKind != JsonValueKind.Object
            || !update.TryGetProperty("callback_query", out var query) || query.ValueKind != JsonValueKind.Object
            || !query.TryGetProperty("data", out var data) || data.ValueKind != JsonValueKind.String
            || !query.TryGetProperty("message", out var message) || message.ValueKind != JsonValueKind.Object
            || !message.TryGetProperty("message_id", out var messageId) || !messageId.TryGetInt64(out var mid)
            || !message.TryGetProperty("chat", out var chat) || chat.ValueKind != JsonValueKind.Object
            || !chat.TryGetProperty("type", out var type) || type.ValueKind != JsonValueKind.String || type.GetString() != "private"
            || !chat.TryGetProperty("id", out var id) || id.ValueKind != JsonValueKind.Number || !id.TryGetInt64(out var chatId))
            return null;
        var parts = data.GetString()!.Split(':');
        if (parts is not ["fr", _, "friends" or "cancel"] || !Guid.TryParseExact(parts[1], "D", out var request)) return null;
        return new FriendRequestTap(chatId, mid, request, parts[2] == "friends");
    }

    /// <summary>The code of a "/start &lt;code&gt;" message; null for any other text.</summary>
    public static string? StartCode(string? text) =>
        text is not null && text.StartsWith("/start ", StringComparison.Ordinal) && text[7..].Trim() is { Length: > 0 and <= 64 } code
            ? code
            : null;
}

/// <summary>The Telegram chat and the one-time link code of an account (<c>users.telegram_*</c>).</summary>
public interface ITelegramLinkRepository
{
    /// <summary>The chat of the account; null when the reader has not pressed Start.</summary>
    Task<long?> GetChatAsync(Guid userId, CancellationToken ct);

    /// <summary>The account linked to the chat; null when none is.</summary>
    Task<Guid?> GetUserByChatAsync(long chatId, CancellationToken ct);

    /// <summary>Keeps a new code hash for the account. False for a guest or a user that is gone.</summary>
    Task<bool> StartLinkAsync(Guid userId, string codeHash, DateTimeOffset expiresAt, CancellationToken ct);

    /// <summary>The reader pressed Start: the code becomes the chat. Null for an unknown or old code.</summary>
    Task<Guid?> CompleteLinkAsync(string codeHash, long chatId, CancellationToken ct);

    Task UnlinkAsync(Guid userId, CancellationToken ct);
}

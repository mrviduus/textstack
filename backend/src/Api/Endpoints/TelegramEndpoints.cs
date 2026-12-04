using System.Text.Json;
using Api.Extensions;
using Application.Friends;
using Application.Identity;
using Application.Telegram;
using Contracts.Telegram;

namespace Api.Endpoints;

/// <summary>
/// Telegram for an account (#1754). The Profile tab gets a bot link with a one-time code; the reader presses Start;
/// Telegram posts the update to <c>/telegram/webhook</c>, and the code becomes the reader's chat. The answer to the
/// webhook carries the bot's reply. A tap on a friend request button (#1758) also comes here.
/// </summary>
public static class TelegramEndpoints
{
    public const string SecretHeader = "X-Telegram-Bot-Api-Secret-Token";

    public static void MapTelegramEndpoints(this WebApplication app)
    {
        var me = app.MapGroup("/me/telegram").WithTags("Telegram").RejectOAuthTokens();

        me.MapGet("", async (HttpContext h, IAuthService a, TelegramSettings bot, ITelegramLinkRepository links, CancellationToken ct) =>
            h.GetUserId(a) is not { } userId
                ? Results.Unauthorized()
                : Results.Ok(new TelegramStatusDto(bot.Configured, bot.Configured && await links.GetChatAsync(userId, ct) is not null)));

        me.MapPost("/link", async (HttpContext h, IAuthService a, TelegramSettings bot, ITelegramLinkRepository links, CancellationToken ct) =>
        {
            if (h.GetUserId(a) is not { } userId) return Results.Unauthorized();
            if (!bot.Configured) return Results.NotFound();
            var code = TelegramLinks.NewCode();
            if (!await links.StartLinkAsync(userId, DeviceCodes.HashToken(code), DateTimeOffset.UtcNow + TelegramLinks.CodeLifetime, ct))
                return Results.Problem(title: "Account required", detail: "Create a free account to connect Telegram.",
                    statusCode: StatusCodes.Status403Forbidden);
            return Results.Ok(new TelegramLinkDto($"https://t.me/{bot.BotUsername}?start={code}"));
        });

        me.MapDelete("", async (HttpContext h, IAuthService a, ITelegramLinkRepository links, CancellationToken ct) =>
        {
            if (h.GetUserId(a) is not { } userId) return Results.Unauthorized();
            await links.UnlinkAsync(userId, ct);
            return Results.NoContent();
        });

        app.MapPost("/telegram/webhook", Webhook).WithTags("Telegram");
    }

    /// <summary>
    /// An update from Telegram. Only a request with the secret of <c>setWebhook</c> counts. Telegram sends an update
    /// again until it gets a 200, so every update it may send answers 200.
    /// </summary>
    private static async Task<IResult> Webhook(HttpContext http, TelegramSettings bot, ITelegramLinkRepository links, FriendService friends, CancellationToken ct)
    {
        if (!bot.Configured || !TelegramLinks.SameSecret(http.Request.Headers[SecretHeader].ToString(), bot.WebhookSecret!))
            return Results.NotFound();

        JsonElement update;
        try { update = await JsonSerializer.DeserializeAsync<JsonElement>(http.Request.Body, cancellationToken: ct); }
        catch (JsonException) { return Results.Ok(); }

        if (TelegramLinks.FriendRequestCallback(update) is { } tap) return await DecideAsync(tap, links, friends, ct);
        if (TelegramLinks.PrivateMessage(update) is not var (chatId, text)) return Results.Ok();
        if (!text.StartsWith("/start", StringComparison.Ordinal)) return Results.Ok();
        if (TelegramLinks.StartCode(text) is not { } code)
            return Reply(chatId, "To get TextStack messages here, open the Profile tab in TextStack and tap \"Connect Telegram\".");

        return await links.CompleteLinkAsync(DeviceCodes.HashToken(code), chatId, ct) is null
            ? Reply(chatId, "This link is old. Open the Profile tab in TextStack and tap \"Connect Telegram\" again.")
            : Reply(chatId, "TextStack is connected. Friend requests will come here.");
    }

    /// <summary>
    /// A tap on Friends or Cancel under a friend request (#1758). Only the receiver's own linked chat decides; the
    /// message then says what happened. Anything else answers 200 with no reply.
    /// </summary>
    private static async Task<IResult> DecideAsync(FriendRequestTap tap, ITelegramLinkRepository links, FriendService friends, CancellationToken ct)
    {
        if (await links.GetUserByChatAsync(tap.ChatId, ct) is not { } userId
            || await friends.DecideAndShareAsync(userId, tap.RequestId, tap.Friends, ct) is not ({ } decided, var share))
            return Results.Ok();
        var name = string.IsNullOrWhiteSpace(decided.FromName) ? "this reader" : decided.FromName;
        var text = decided.Status != FriendRequest.Accepted ? "Request declined."
            : decided.WereFriends ? share switch
            {
                GrantOutcome.Created or GrantOutcome.Existing => $"{name} can read \"{decided.BookTitle}\" now.",
                GrantOutcome.Limit => $"\"{decided.BookTitle}\" already has {BookGrantService.MaxReaders} readers: open it in TextStack to choose.",
                GrantOutcome.NoContent => $"To share \"{decided.BookTitle}\", open it in TextStack once, then use Who can read.",
                _ => $"\"{decided.BookTitle}\" was not shared: open TextStack and use Who can read.",
            }
            : share is GrantOutcome.Created or GrantOutcome.Existing ? $"You and {name} are friends now. {name} can read \"{decided.BookTitle}\"."
            : share is GrantOutcome.Limit ? $"You and {name} are friends now. \"{decided.BookTitle}\" already has {BookGrantService.MaxReaders} readers: open it in TextStack to choose."
            : share is GrantOutcome.NoContent ? $"You and {name} are friends now. To share \"{decided.BookTitle}\", open it in TextStack once, then use Who can read."
            : $"You and {name} are friends now.";
        return Results.Json(new { method = "editMessageText", chat_id = tap.ChatId, message_id = tap.MessageId, text });
    }

    /// <summary>The bot's reply, as the answer to the webhook (Telegram runs it as a sendMessage call).</summary>
    private static IResult Reply(long chatId, string text) =>
        Results.Json(new { method = "sendMessage", chat_id = chatId, text });
}

using System.Text.Json;
using Api.Services;
using Application.Telegram;
using Microsoft.Extensions.Logging;
using NSubstitute;
using TextStack.UnitTests.Fakes;

namespace TextStack.UnitTests;

/// <summary>
/// A friend request reaches the receiver's Telegram chat (#1793). A real bot token has a colon
/// (<c>&lt;digits&gt;:&lt;letters&gt;</c>), which once made the path <c>bot123:ABC/…</c> read as a URI scheme: every
/// send threw NotSupportedException.
/// </summary>
public class TelegramBotTests
{
    private const string Token = "123456:ABC-def_ghi";

    private sealed class Recorder(Func<HttpResponseMessage> answer) : HttpMessageHandler
    {
        public List<(HttpMethod Method, Uri? Uri, string Body)> Requests { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Requests.Add((request.Method, request.RequestUri, await request.Content!.ReadAsStringAsync(ct)));
            return answer();
        }
    }

    private static (TelegramBot Bot, Guid Receiver, CapturingLogger<TelegramBot> Logger) Bot(Recorder handler, long? adminChat = null)
    {
        var links = Substitute.For<ITelegramLinkRepository>();
        var receiver = Guid.NewGuid();
        links.GetChatAsync(receiver, Arg.Any<CancellationToken>()).Returns(42L);
        var logger = new CapturingLogger<TelegramBot>();
        var http = new HttpClient(handler) { BaseAddress = TelegramBot.BaseAddress };
        return (new TelegramBot(http, new TelegramSettings("textstack_bot", "secret", Token, adminChat), links, logger), receiver, logger);
    }

    [Fact]
    public async Task SendFriendRequestAsync_ARealTokenFormat_PostsTheRequestToTheReceiversChat()
    {
        using var handler = new Recorder(() => new HttpResponseMessage(System.Net.HttpStatusCode.OK));
        var (bot, receiver, logger) = Bot(handler);
        var request = Guid.NewGuid();

        await bot.SendFriendRequestAsync(receiver, "Alice", "Dune", request);

        Assert.Empty(logger.Entries);
        var (method, uri, body) = Assert.Single(handler.Requests);
        Assert.Equal((HttpMethod.Post, new Uri($"https://api.telegram.org/bot{Token}/sendMessage")), (method, uri));
        var json = JsonDocument.Parse(body).RootElement;
        Assert.Equal(42L, json.GetProperty("chat_id").GetInt64());
        // An accept shares the book: the message says so before the tap.
        Assert.Contains("Alice can read your copy of \"Dune\"", json.GetProperty("text").GetString());
        var buttons = json.GetProperty("reply_markup").GetProperty("inline_keyboard").EnumerateArray()
            .Select(row => row[0].GetProperty("callback_data").GetString());
        Assert.Equal([TelegramLinks.FriendCallback(request, true), TelegramLinks.FriendCallback(request, false)], buttons);
    }

    [Fact]
    public async Task SendFriendRequestAsync_TelegramIsDown_LogsAWarningWithoutTheToken()
    {
        using var handler = new Recorder(() => throw new HttpRequestException($"failed: https://api.telegram.org/bot{Token}/sendMessage"));
        var (bot, receiver, logger) = Bot(handler);

        await bot.SendFriendRequestAsync(receiver, "Alice", null, Guid.NewGuid());

        var entry = Assert.Single(logger.Entries);
        Assert.Equal(LogLevel.Warning, entry.Level);
        Assert.DoesNotContain(Token, entry.Message);
    }

    [Theory]
    [InlineData("Anya", "New TextStack account (Google)\nName: Anya\nEmail: anya@example.com")]
    [InlineData(null, "New TextStack account (Google)\nName: none\nEmail: anya@example.com")]
    public async Task SendNewAccountAsync_OwnerChatSet_OwnerGetsTheMethodTheNameAndTheEmail(string? name, string text)
    {
        using var handler = new Recorder(() => new HttpResponseMessage(System.Net.HttpStatusCode.OK));
        var (bot, _, logger) = Bot(handler, adminChat: 7);

        await bot.SendNewAccountAsync("Google", name, "anya@example.com");

        Assert.Empty(logger.Entries);
        var json = JsonDocument.Parse(Assert.Single(handler.Requests).Body).RootElement;
        Assert.Equal((7L, text), (json.GetProperty("chat_id").GetInt64(), json.GetProperty("text").GetString()));
    }

    [Fact]
    public async Task SendNewAccountAsync_NoOwnerChat_NoMessage()
    {
        using var handler = new Recorder(() => new HttpResponseMessage(System.Net.HttpStatusCode.OK));
        var (bot, _, _) = Bot(handler);

        await bot.SendNewAccountAsync("email", "Anya", "anya@example.com");

        Assert.Empty(handler.Requests);
    }
}

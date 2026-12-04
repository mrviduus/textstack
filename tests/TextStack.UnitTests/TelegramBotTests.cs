using Api.Services;
using Application.Telegram;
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
    private sealed class Recorder : HttpMessageHandler
    {
        public List<Uri?> Uris { get; } = [];

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Uris.Add(request.RequestUri);
            return Task.FromResult(new HttpResponseMessage(System.Net.HttpStatusCode.OK));
        }
    }

    [Fact]
    public async Task SendFriendRequestAsync_ARealTokenFormat_PostsToTheBotsSendMessage()
    {
        var handler = new Recorder();
        var links = Substitute.For<ITelegramLinkRepository>();
        var receiver = Guid.NewGuid();
        links.GetChatAsync(receiver, Arg.Any<CancellationToken>()).Returns(42L);
        var logger = new CapturingLogger<TelegramBot>();
        var bot = new TelegramBot(new HttpClient(handler) { BaseAddress = TelegramBot.BaseAddress },
            new TelegramSettings("textstack_bot", "secret", "123456:ABC-def_ghi"), links, logger);

        await bot.SendFriendRequestAsync(receiver, "Alice", "Dune", Guid.NewGuid());

        Assert.Empty(logger.Entries);
        Assert.Equal(new Uri("https://api.telegram.org/bot123456:ABC-def_ghi/sendMessage"), Assert.Single(handler.Uris));
    }
}

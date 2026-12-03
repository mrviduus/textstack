using System.Text.Json;
using Application.Telegram;

namespace TextStack.UnitTests;

/// <summary>The bot link's code (#1754): Telegram accepts it as a start parameter, and the webhook reads it back.</summary>
public class TelegramLinksTests
{
    [Fact]
    public void NewCode_TwoLinks_DifferentCodesTelegramAccepts()
    {
        var (a, b) = (TelegramLinks.NewCode(), TelegramLinks.NewCode());

        Assert.NotEqual(a, b);
        Assert.Matches("^[A-Za-z0-9_-]{43}$", a);
    }

    [Theory]
    [InlineData("/start abc_-1", "abc_-1")]
    [InlineData("/start", null)]
    [InlineData("/start ", null)]
    [InlineData("hello", null)]
    [InlineData(null, null)]
    public void StartCode_MessageText_CodeOnlyFromStart(string? text, string? code) =>
        Assert.Equal(code, TelegramLinks.StartCode(text));

    [Theory]
    [InlineData("""{"message":{"chat":{"id":42,"type":"private"},"text":"/start abc"}}""", true)]
    [InlineData("""{"message":{"chat":{"id":42,"type":"group"},"text":"/start abc"}}""", false)]
    [InlineData("""{"message":{"chat":{"id":"42","type":"private"},"text":"/start abc"}}""", false)]
    [InlineData("""{"message":{"chat":{"id":42,"type":"private"}}}""", false)]
    [InlineData("""{"callback_query":{}}""", false)]
    [InlineData("""[1,2]""", false)]
    public void PrivateMessage_Update_OnlyATextInAPrivateChat(string json, bool read)
    {
        var message = TelegramLinks.PrivateMessage(JsonDocument.Parse(json).RootElement);

        Assert.Equal(read ? (42L, "/start abc") : null, message);
    }

    [Theory]
    [InlineData("the-secret", true)]
    [InlineData("the-secreT", false)]
    [InlineData("", false)]
    public void SameSecret_Header_OnlyTheExactSecret(string header, bool same) =>
        Assert.Equal(same, TelegramLinks.SameSecret(header, "the-secret"));

    // ===== Friend request buttons (#1758) =====

    private const string Request = "5d0f3b52-9c1e-4c55-9a39-0e6f0a3f1b11";

    private static JsonElement Tap(string data, string chatType = "private", object? chatId = null) => JsonSerializer.SerializeToElement(
        new { callback_query = new { id = "7", data, message = new { message_id = 9, chat = new { id = chatId ?? 42L, type = chatType } } } });

    [Fact]
    public void FriendCallback_BothButtons_ReadBackUnderTelegramsLimit()
    {
        var id = Guid.Parse(Request);
        foreach (var friends in new[] { true, false })
        {
            var data = TelegramLinks.FriendCallback(id, friends);
            Assert.True(data.Length <= 64);
            Assert.Equal(new FriendRequestTap(42, 9, id, friends), TelegramLinks.FriendRequestCallback(Tap(data)));
        }
    }

    [Theory]
    [InlineData("fr:" + Request + ":maybe", "private", null)]
    [InlineData("fr:not-a-guid:friends", "private", null)]
    [InlineData("xx:" + Request + ":friends", "private", null)]
    [InlineData("fr:" + Request + ":friends:1", "private", null)]
    [InlineData("fr:" + Request + ":friends", "group", null)]
    [InlineData("fr:" + Request + ":friends", "private", "42")]
    public void FriendRequestCallback_OtherDataOrChat_Null(string data, string chatType, string? chatId) =>
        Assert.Null(TelegramLinks.FriendRequestCallback(Tap(data, chatType, chatId)));

    [Theory]
    [InlineData("""{"message":{"chat":{"id":42,"type":"private"},"text":"/start abc"}}""")]
    [InlineData("""{"callback_query":{"data":"fr:5d0f3b52-9c1e-4c55-9a39-0e6f0a3f1b11:friends"}}""")]
    [InlineData("""[1,2]""")]
    public void FriendRequestCallback_NotATapOnAMessage_Null(string json) =>
        Assert.Null(TelegramLinks.FriendRequestCallback(JsonDocument.Parse(json).RootElement));
}

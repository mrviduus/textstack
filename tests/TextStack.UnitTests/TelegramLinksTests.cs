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
}

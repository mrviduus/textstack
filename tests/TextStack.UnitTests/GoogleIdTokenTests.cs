using Application.Identity;
using Microsoft.Extensions.Logging;
using TextStack.UnitTests.Fakes;

namespace TextStack.UnitTests;

/// <summary>
/// A reader's Google sign-in is refused (#1789): the server logs why, and the log line itself never fails the request.
/// </summary>
public class GoogleIdTokenTests
{
    [Theory]
    [InlineData("not-a-token")]
    [InlineData("a.b.c")] // not base64: FormatException in the library, once a 500
    [InlineData("YQ.YQ.YQ")] // base64 of "a": not JSON
    [InlineData("bnVsbA.bnVsbA.bnVsbA")] // base64 of "null"
    [InlineData("")]
    public async Task VerifyGoogleAsync_TokenThatDoesNotParse_IsNullAndLogsTheReason(string idToken)
    {
        var logger = new CapturingLogger<ProviderTokens>();
        var tokens = new ProviderTokens(new GoogleSettings { ClientId = "web-client" }, logger: logger);

        Assert.Null(await tokens.VerifyGoogleAsync(idToken));

        var entry = Assert.Single(logger.Entries);
        Assert.Equal(LogLevel.Information, entry.Level);
        Assert.StartsWith("Google sign-in refused: ", entry.Message);
        Assert.True(idToken == "" || entry.Message.EndsWith("(aud unreadable)"), entry.Message);
    }
}

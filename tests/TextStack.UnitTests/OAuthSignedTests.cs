using Application.Identity;

namespace TextStack.UnitTests;

/// <summary>The OAuth request, code and client id as signed tokens (ADR-038 decision C): nothing stores them.</summary>
public class OAuthSignedTests
{
    private static JwtTokens Tokens(string secret = TestTokens.Secret, TimeProvider? clock = null) =>
        new(new JwtSettings { SecretKey = secret, Issuer = TestTokens.Issuer }, clock);

    private static readonly OAuthRequest Request = new(
        "tsc_x", "Claude", "https://claude.ai/api/mcp/auth_callback", "st-1", new string('a', 43), "https://textstack.app/mcp", "library");

    [Fact]
    public void MintClientId_RoundTrip_TheNameAndEveryRedirect()
    {
        string[] uris = ["https://claude.ai/cb", "http://127.0.0.1/cb"];

        var clientId = Tokens().MintClientId("Claude", uris);

        Assert.StartsWith(OAuth.ClientIdPrefix, clientId);
        var client = Tokens().ReadClientId(clientId)!;
        Assert.Equal("Claude", client.ClientName);
        Assert.Equal(uris, client.RedirectUris);
        Assert.Equal(["https://claude.ai/cb"], Tokens().ReadClientId(Tokens().MintClientId("Claude", ["https://claude.ai/cb"]))!.RedirectUris);
    }

    [Fact]
    public void ReadClientId_ForgedTamperedOrForeign_Null()
    {
        var forged = Tokens("a-DIFFERENT-signing-key-long-enough-for-hmac-sha256-xyz").MintClientId("Claude", ["https://evil.test/cb"]);
        var parts = Tokens().MintClientId("Claude", ["https://claude.ai/cb"]).Split('.');
        var evil = Tokens().MintClientId("Claude", ["https://evil.test/cb"]).Split('.')[1];

        Assert.Null(Tokens().ReadClientId(forged));
        Assert.Null(Tokens().ReadClientId($"{parts[0]}.{evil}.{parts[2]}"));
        Assert.Null(Tokens().ReadClientId("tsc_" + Guid.NewGuid())); // a client id of the old table
        Assert.Null(Tokens().ReadClientId(Tokens().MintRequest(Request))); // another purpose, without the prefix
        Assert.Null(Tokens().ReadClientId("tsc_" + Tokens().MintRequest(Request))); // another purpose
    }

    [Fact]
    public void MintRequest_RoundTripAndAfterItsDeadline_TheRequestAndWhenItExpires()
    {
        var clock = new SteppedClock { Now = DateTimeOffset.UtcNow - OAuth.ConsentLifetime - TimeSpan.FromMinutes(1) };

        var expired = Tokens().ReadRequest(Tokens(clock: clock).MintRequest(Request))!;
        var live = Tokens().ReadRequest(Tokens().MintRequest(Request with { State = null }))!;

        // An expired request still reads back: the consent page says it expired.
        Assert.Equal(Request, expired.Request);
        Assert.True(expired.ExpiresAt < DateTimeOffset.UtcNow);
        Assert.Equal(Request with { State = null }, live.Request);
        Assert.True(live.ExpiresAt > DateTimeOffset.UtcNow);
    }

    [Fact]
    public void MintCode_RoundTrip_TheRequestTheApproverAndItsTokensIssueTime()
    {
        // The approving access token's iat, not the approval time: a token from before a reset makes no grant.
        var tokenIssuedAt = DateTimeOffset.UtcNow.AddMinutes(-20).AddTicks(-7);
        var user = Guid.NewGuid();

        var code = Tokens().ReadCode(Tokens().MintCode(Request, user, tokenIssuedAt))!;

        Assert.Equal(new OAuthCode(Request, user, tokenIssuedAt), code);
    }

    [Fact]
    public void ReadCode_ExpiredForgedOrAnotherPurpose_Null()
    {
        var old = new SteppedClock { Now = DateTimeOffset.UtcNow - OAuth.CodeLifetime - TimeSpan.FromSeconds(1) };
        var user = Guid.NewGuid();

        Assert.Null(Tokens().ReadCode(Tokens(clock: old).MintCode(Request, user, DateTimeOffset.UtcNow)));
        Assert.Null(Tokens().ReadCode(Tokens("a-DIFFERENT-signing-key-long-enough-for-hmac-sha256-xyz").MintCode(Request, user, DateTimeOffset.UtcNow)));
        // A request is not a code, a code is not a request, and neither is an access token.
        Assert.Null(Tokens().ReadCode(Tokens().MintRequest(Request)));
        Assert.Null(Tokens().ReadRequest(Tokens().MintCode(Request, user, DateTimeOffset.UtcNow)));
        Assert.Null(Tokens().ValidateAccessToken(Tokens().MintCode(Request, user, DateTimeOffset.UtcNow)));
        Assert.Null(Tokens().ReadCode(Tokens().MintAccessToken(user, "r@example.test", null, false)));
        Assert.Null(Tokens().ReadCode(null));
    }
}

using System.Globalization;
using System.Security.Claims;

namespace Application.Identity;

/// <summary>A client the authorization server knows: one it registered (DCR) or a fetched metadata document (CIMD).</summary>
public sealed record OAuthClient(string ClientId, string ClientName, string[] RedirectUris);

/// <summary>What a client asked for on <c>/oauth/authorize</c>, once checked: the consent page shows it, the code carries it.</summary>
public sealed record OAuthRequest(
    string ClientId, string ClientName, string RedirectUri, string? State, string CodeChallenge, string Resource, string Scope);

/// <summary>A consent request read back: what it asks for and when it stops being shown.</summary>
public sealed record OAuthPendingRequest(OAuthRequest Request, DateTimeOffset ExpiresAt);

/// <summary>
/// An authorization code read back: the request, who approved it, and the issue time of the access token that approved it
/// (the password reset guard compares it: a token from before a reset makes no grant, even approved after it).
/// </summary>
public sealed record OAuthCode(OAuthRequest Request, Guid UserId, DateTimeOffset ApprovedAt);

/// <summary>
/// The OAuth server's request, code and DCR client id as signed tokens (ADR-038 decision C): nothing is stored until
/// the code is exchanged. Each has its own purpose (audience), so one is never read as another, nor as an access token.
/// A code is used once through the grant's <c>sessions.origin_code_hash</c>.
/// </summary>
public static class OAuthSigned
{
    public const string RequestPurpose = "textstack-oauth-request";
    public const string CodePurpose = "textstack-oauth-code";
    public const string ClientPurpose = "textstack-oauth-client";

    /// <summary>A registered client id stays valid as long as the signing key does.</summary>
    // ponytail: no key id; a new Jwt:SecretKey makes every registered client register again (Claude and ChatGPT do on invalid_client).
    private static readonly TimeSpan ClientLifetime = TimeSpan.FromDays(36500);

    public static string MintClientId(this JwtTokens tokens, string clientName, string[] redirectUris) =>
        OAuth.ClientIdPrefix + tokens.MintSigned(ClientPurpose,
            redirectUris.Select(u => new Claim("ru", u)).Prepend(new Claim("cn", clientName)), ClientLifetime);

    /// <summary>The client a <see cref="MintClientId"/> id names; null when it is not one of ours.</summary>
    public static OAuthClient? ReadClientId(this JwtTokens tokens, string clientId) =>
        clientId.StartsWith(OAuth.ClientIdPrefix, StringComparison.Ordinal)
        && tokens.ReadSigned(clientId[OAuth.ClientIdPrefix.Length..], ClientPurpose) is { } t && t["cn"] is { } name
            ? new OAuthClient(clientId, name, t.All("ru"))
            : null;

    public static string MintRequest(this JwtTokens tokens, OAuthRequest request) =>
        tokens.MintSigned(RequestPurpose, Claims(request), OAuth.ConsentLifetime);

    /// <summary>The request, expired too (the page says so); null when it is not one of ours.</summary>
    public static OAuthPendingRequest? ReadRequest(this JwtTokens tokens, string? token) =>
        tokens.ReadSigned(token, RequestPurpose, allowExpired: true) is { } t && Request(t) is { } request
            ? new OAuthPendingRequest(request, t.ExpiresAt)
            : null;

    /// <param name="tokenIssuedAt">The <c>iat</c> of the access token that approved (to the tick).</param>
    public static string MintCode(this JwtTokens tokens, OAuthRequest request, Guid userId, DateTimeOffset tokenIssuedAt) =>
        tokens.MintSigned(CodePurpose, Claims(request)
            .Append(new Claim("uid", userId.ToString()))
            .Append(new Claim("tiat", tokenIssuedAt.UtcTicks.ToString(CultureInfo.InvariantCulture))), OAuth.CodeLifetime);

    /// <summary>The code, unexpired; null otherwise.</summary>
    public static OAuthCode? ReadCode(this JwtTokens tokens, string? code) =>
        tokens.ReadSigned(code, CodePurpose) is { } t && Request(t) is { } request && Guid.TryParse(t["uid"], out var userId)
        && long.TryParse(t["tiat"], CultureInfo.InvariantCulture, out var ticks)
            ? new OAuthCode(request, userId, new DateTimeOffset(ticks, TimeSpan.Zero))
            : null;

    private static IEnumerable<Claim> Claims(OAuthRequest r)
    {
        yield return new Claim("cid", r.ClientId);
        yield return new Claim("cn", r.ClientName);
        yield return new Claim("ru", r.RedirectUri);
        if (r.State is not null) yield return new Claim("st", r.State);
        yield return new Claim("cc", r.CodeChallenge);
        yield return new Claim("res", r.Resource);
        yield return new Claim("scp", r.Scope);
    }

    private static OAuthRequest? Request(SignedToken t) =>
        t["cid"] is { } cid && t["cn"] is { } cn && t["ru"] is { } ru && t["cc"] is { } cc && t["res"] is { } res && t["scp"] is { } scp
            ? new OAuthRequest(cid, cn, ru, t["st"], cc, res, scp)
            : null;
}

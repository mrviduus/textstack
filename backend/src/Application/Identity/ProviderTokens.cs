using Google.Apis.Auth;
using Microsoft.Extensions.Logging;
using Microsoft.IdentityModel.JsonWebTokens;
using JsonWebToken = Microsoft.IdentityModel.JsonWebTokens.JsonWebToken;
using Microsoft.IdentityModel.Tokens;

namespace Application.Identity;

/// <summary>A sign-in a provider vouched for: Google's verified id token, or Apple's identity token.</summary>
public sealed record ProviderIdentity(string Subject, string? Email, string? Name, string? Picture);

/// <summary>
/// Google and Apple sign-in tokens, read for the identity they name; legacy and V2 alike. Virtual so a
/// test can stand in for the providers.
/// </summary>
public class ProviderTokens(GoogleSettings? google = null, AppleSettings? apple = null, AppleSigningKeys? appleKeys = null,
    ILogger? logger = null)
{
    public const string AppleIssuer = "https://appleid.apple.com";

    private static readonly JsonWebTokenHandler Handler = new();

    /// <summary>The Google account a verified id token names, for this app's client ids; null when it does not verify.</summary>
    public virtual async Task<ProviderIdentity?> VerifyGoogleAsync(string idToken)
    {
        if (google is null)
        {
            logger?.LogInformation("Google sign-in refused: Google:ClientId is not configured");
            return null;
        }
        if (string.IsNullOrWhiteSpace(idToken))
        {
            logger?.LogInformation("Google sign-in refused: no id token");
            return null;
        }
        try
        {
            var audiences = new List<string> { google.ClientId };
            if (!string.IsNullOrWhiteSpace(google.LegacyClientIds))
            {
                audiences.AddRange(google.LegacyClientIds.Split(
                    ',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries));
            }
            var payload = await GoogleJsonWebSignature.ValidateAsync(idToken, new GoogleJsonWebSignature.ValidationSettings
            {
                Audience = audiences
            });
            if (payload.Email is null) logger?.LogInformation("Google sign-in refused: the id token has no email");
            return new ProviderIdentity(payload.Subject, payload.Email, payload.Name, payload.Picture);
        }
        // A malformed token throws from the library's decoding before its own checks (#1789: a 500, not a 401).
        // Not a network error or a cancel: a Google outage must stay visible.
        catch (Exception ex) when (ex is not (HttpRequestException or OperationCanceledException))
        {
            // The library's own reason ("untrusted 'aud' claim", "expired", …), else only the exception's type (other
            // messages quote the payload); and the token's aud, cut and cleaned (unverified: the caller chose it). The
            // aud is a client id, the usual cause (#1789: a build that asks Google for another client id).
            var reason = ex is InvalidJwtException ? ex.Message : ex.GetType().Name;
            logger?.LogInformation("Google sign-in refused: {Reason} (aud {Audience})", reason, UnverifiedAudience(idToken));
            return null;
        }
    }

    private static string UnverifiedAudience(string idToken)
    {
        try
        {
            var aud = string.Join(',', new JsonWebToken(idToken).Audiences);
            return new string(aud.Take(100).Select(c => char.IsControl(c) ? '?' : c).ToArray());
        }
        // Only for a log line: a malformed token must not turn the 401 into a 500.
        catch (Exception) { return "unreadable"; }
    }

    /// <summary>
    /// The Apple account an identity token names: RS256-signed by one of Apple's published keys, issued by
    /// Apple, for this app's bundle id, unexpired. Null otherwise, and always null without <c>Apple:BundleId</c>.
    /// </summary>
    public virtual async Task<ProviderIdentity?> VerifyAppleAsync(string identityToken, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(apple?.BundleId)) return null;

        JsonWebToken parsed;
        try
        {
            parsed = Handler.ReadJsonWebToken(identityToken);
        }
        catch (Exception ex)
        {
            // Any malformed input (not a JWT, bad base64, bad JSON) is a refusal, never an error.
            logger?.LogInformation("Apple sign-in refused: unreadable identity token ({Reason})", ex.GetType().Name);
            return null;
        }
        if (parsed.IsEncrypted)
        {
            logger?.LogInformation("Apple sign-in refused: encrypted identity token");
            return null;
        }

        var result = await Handler.ValidateTokenAsync(parsed, new TokenValidationParameters
        {
            ValidIssuer = AppleIssuer,
            ValidAudience = apple.BundleId,
            IssuerSigningKeys = await (appleKeys ?? AppleSigningKeys.Shared).GetAsync(parsed.Kid, logger, ct),
            ValidAlgorithms = [SecurityAlgorithms.RsaSha256],
            RequireSignedTokens = true,
            RequireExpirationTime = true,
            ClockSkew = TimeSpan.FromMinutes(1),
        });
        if (!result.IsValid || result.SecurityToken is not JsonWebToken token)
        {
            logger?.LogInformation("Apple sign-in refused: {Reason}", result.Exception?.GetType().Name ?? "invalid token");
            return null;
        }

        // An email Apple has not verified counts as none (the relay address is used instead).
        var email = token.TryGetPayloadValue<string>("email", out var e) && EmailVerified(token) ? e : null;
        return string.IsNullOrEmpty(token.Subject) ? null : new ProviderIdentity(token.Subject, email, null, null);
    }

    // Apple sends email_verified as the string "true" or as a JSON boolean.
    private static bool EmailVerified(JsonWebToken token) =>
        token.TryGetPayloadValue<bool>("email_verified", out var verified) ? verified
        : token.TryGetPayloadValue<string>("email_verified", out var text) && string.Equals(text, "true", StringComparison.OrdinalIgnoreCase);
}

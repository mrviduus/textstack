using Google.Apis.Auth;
using Microsoft.Extensions.Logging;
using JsonWebToken = Microsoft.IdentityModel.JsonWebTokens.JsonWebToken;

namespace Application.Identity;

/// <summary>A sign-in a provider vouched for: Google's verified id token.</summary>
public sealed record ProviderIdentity(string Subject, string? Email, string? Name, string? Picture);

/// <summary>
/// Google sign-in tokens, read for the identity they name. Virtual so a test can stand in for Google.
/// </summary>
public class ProviderTokens(GoogleSettings? google = null, ILogger? logger = null)
{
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
}
